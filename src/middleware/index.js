import { oauth, setupOAuthMetadata } from './oauth.js';
import morgan from "morgan";
import cors from "cors";
import express from "express";
import { CONFIG } from '../config/config.js';
import { setupHealth } from '../routes/health.js';
import { verifySigv4Token, SIGV4_TOKEN_PREFIX } from '../utils/sigv4Auth.js';

/**
 * Error handling middleware
 */
export const errorHandler = (err, req, res, next) => {
  console.error('❌ Unhandled error:', err);
  
  // Don't send error details in production
  const isDevelopment = process.env.NODE_ENV === 'development';
  
  res.status(500).json({
    error: {
      code: -32603,
      message: "Internal server error",
      ...(isDevelopment && { data: err.message, stack: err.stack })
    }
  });
};

/**
 * Request logging middleware
 */
export const requestLogger = morgan('combined', {
  skip: (req, res) => {
    // Skip logging for health checks and keep-alive requests
    return req.url === '/health' || req.url.includes('keepalive');
  }
});

/**
 * CORS middleware with custom configuration
 */
export const corsMiddleware = cors(CONFIG.cors);

/**
 * JSON parsing middleware with error handling
 */
export const jsonParser = express.json({
  limit: '10mb',
  type: 'application/json'
});

/**
 * Request validation middleware
 */
export const validateJsonRpc = (req, res, next) => {
  // Only validate for MCP endpoints
  if (!req.path.includes('/mcp') && !req.path.includes('/sse')) {
    return next();
  }

  const { jsonrpc, method, id } = req.body || {};
  
  if (req.method === 'POST' && (!jsonrpc || jsonrpc !== '2.0')) {
    return res.status(400).json({
      jsonrpc: "2.0",
      id: id || null,
      error: {
        code: -32600,
        message: "Invalid Request - missing or invalid jsonrpc version"
      }
    });
  }

  if (req.method === 'POST' && !method) {
    return res.status(400).json({
      jsonrpc: "2.0",
      id: id || null,
      error: {
        code: -32600,
        message: "Invalid Request - missing method"
      }
    });
  }

  next();
};

const extractRequestToken = (req) => {
  const authHeader = String(req.headers.authorization || '');
  if (authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }

  const pathMatch = req.path.match(/^\/mcp\/api\/v1\/u\/([^/]+)\/sse$/);
  if (pathMatch && pathMatch[1]) {
    return decodeURIComponent(pathMatch[1]).trim();
  }

  return '';
};

export const authenticateRequest = async (req, res, next) => {
  if (!CONFIG.auth.requireAuth && !oauth) {
    return next();
  }

  const token = extractRequestToken(req);

  if (!token) {
    oauth?.challenge(res);
    return res.status(401).json({
      error: {
        code: -32001,
        message: "Unauthorized"
      }
    });
  }

  if (CONFIG.auth.tokens.includes(token)) {
    req.mcpAuthToken = token;
    return next();
  }

  if (token.startsWith(SIGV4_TOKEN_PREFIX) && CONFIG.auth.sigv4AllowedArns.length > 0) {
    const callerArn = await verifySigv4Token(token, CONFIG.auth.sigv4AllowedArns);
    if (callerArn) {
      req.mcpAuthToken = token;
      req.mcpAuthArn = callerArn;
      return next();
    }
  }

  if (oauth) {
    try { req.mcpAuthSubject = await oauth.verify(token); return next(); }
    catch { oauth.challenge(res); return res.status(401).json({ error: { code: -32001, message: 'Sign in to this MCP connection' } }); }
  }

  return res.status(403).json({
    error: {
      code: -32003,
      message: "Forbidden"
    }
  });
};

/**
 * Rate limiting middleware (simple implementation)
 */
export const rateLimiter = (maxRequests = 100, windowMs = 60000) => {
  const clients = new Map();

  return (req, res, next) => {
    const clientId = req.ip || req.connection.remoteAddress;
    const now = Date.now();
    
    if (!clients.has(clientId)) {
      clients.set(clientId, { count: 1, resetTime: now + windowMs });
      return next();
    }

    const client = clients.get(clientId);
    
    if (now > client.resetTime) {
      // Reset the counter
      client.count = 1;
      client.resetTime = now + windowMs;
      return next();
    }

    if (client.count >= maxRequests) {
      return res.status(429).json({
        error: {
          code: -32603,
          message: "Too many requests"
        }
      });
    }

    client.count++;
    next();
  };
};

/**
 * Setup all middleware
 */
export const setupMiddleware = (app) => {
  // Basic middleware
  app.use(requestLogger);
  app.use(corsMiddleware);
  app.use(jsonParser);
  
  // Infrastructure probes expose liveness only; all application routes require authentication.
  setupHealth(app);
  setupOAuthMetadata(app);

  // Custom middleware
  app.use(authenticateRequest);
  app.use(validateJsonRpc);
  app.use(rateLimiter(200, 60000)); // 200 requests per minute
  
  // Error handling (must be last)
  app.use(errorHandler);
};
