FROM node:22-alpine
ARG APP_VERSION=dev
LABEL org.opencontainers.image.title="Solodev AgentCore Chat" \
      org.opencontainers.image.version="${APP_VERSION}" \
      org.opencontainers.image.source="https://github.com/techcto/openapi-mcp-server"
WORKDIR /app
COPY products/chat/package*.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force
COPY --chown=node:node products/chat/*.mjs ./
USER node
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 CMD node -e "fetch('http://127.0.0.1:8080/ping').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
ENV OTEL_NODE_ENABLED_INSTRUMENTATIONS=http,undici \
    OTEL_INSTRUMENTATION_GENAI_CAPTURE_MESSAGE_CONTENT=false \
    OTEL_LOGS_EXPORTER=none \
    OTEL_METRICS_EXPORTER=none
CMD ["node", "--experimental-loader=@opentelemetry/instrumentation/hook.mjs", "--import=@aws/aws-distro-opentelemetry-node-autoinstrumentation/register", "server.mjs"]
