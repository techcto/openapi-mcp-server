import { createRemoteJWKSet, jwtVerify } from 'jose';

// The existing identity provider owns sign-in, consent, PKCE and token issuance.
// This service only publishes resource metadata and validates access tokens.
export function oauthResource(env = process.env) {
  if (!env.MCP_OAUTH_ISSUER) return null;
  const issuer = new URL(env.MCP_OAUTH_ISSUER);
  const resource = new URL(env.MCP_OAUTH_RESOURCE);
  const subjects = String(env.MCP_OAUTH_SUBJECTS || '').split(',').map(value => value.trim()).filter(Boolean);
  if (issuer.protocol !== 'https:' || resource.protocol !== 'https:' || issuer.username || issuer.password || resource.username || resource.password || issuer.search || issuer.hash || resource.hash || !env.MCP_OAUTH_AUDIENCE || !/^mcp:[A-Za-z0-9_-]{3,80}$/.test(env.MCP_OAUTH_SCOPE || '') || !subjects.length) {
    throw new Error('MCP OAuth requires HTTPS issuer/resource, an audience and authorized user subjects');
  }
  const metadataUrl = new URL('/.well-known/oauth-protected-resource', resource).href;
  let keysPromise;
  const keys = () => keysPromise ??= (async () => {
    const discovery = await fetch(`${issuer.href.replace(/\/$/, '')}/.well-known/openid-configuration`, { redirect: 'error', signal: AbortSignal.timeout(5000) });
    if (!discovery.ok) throw new Error('OAuth discovery unavailable');
    const metadata = await discovery.json();
    const jwks = new URL(metadata.jwks_uri);
    if (metadata.issuer !== env.MCP_OAUTH_ISSUER || jwks.protocol !== 'https:' || jwks.origin !== issuer.origin || jwks.username || jwks.password) throw new Error('Invalid OAuth discovery');
    return createRemoteJWKSet(jwks, { timeoutDuration: 5000 });
  })().catch(error => { keysPromise = undefined; throw error; });
  return {
    metadataUrl,
    metadata: { resource: resource.href, authorization_servers: [env.MCP_OAUTH_ISSUER], scopes_supported: [env.MCP_OAUTH_SCOPE] },
    challenge(res) { res.setHeader('WWW-Authenticate', `Bearer resource_metadata="${metadataUrl}", scope="${env.MCP_OAUTH_SCOPE}"`); },
    async verify(token) {
      const { payload } = await jwtVerify(token, await keys(), { issuer: env.MCP_OAUTH_ISSUER, audience: env.MCP_OAUTH_AUDIENCE, algorithms: ['RS256', 'ES256'], requiredClaims: ['exp', 'sub'] });
      if (!String(payload.scope || '').split(' ').includes(env.MCP_OAUTH_SCOPE)) throw new Error('Missing MCP scope');
      if (!subjects.includes(payload.sub)) throw new Error('User is not authorized for this MCP connection');
      return payload.sub;
    },
  };
}

export const oauth = oauthResource();
export function setupOAuthMetadata(app) {
  if (!oauth) return;
  app.get('/.well-known/oauth-protected-resource', (_req, res) => res.json(oauth.metadata));
  app.get('/.well-known/oauth-protected-resource/mcp', (_req, res) => res.json(oauth.metadata));
}
