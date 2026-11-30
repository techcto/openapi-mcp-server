// AgentCore sets OTEL_SERVICE_NAME; other delivery modes keep their existing logging.
if (process.env.OTEL_SERVICE_NAME) await import('@aws/aws-distro-opentelemetry-node-autoinstrumentation/register');
