import { context, propagation, SpanStatusCode, trace } from '@opentelemetry/api';

/** Record tool metadata only; credentials, arguments and results stay out of traces. */
export function traceTool(name, operation) {
  const session = propagation.getBaggage(context.active())?.getEntry('session.id')?.value;
  return trace.getTracer('openapi-mcp').startActiveSpan(`execute_tool ${name}`, {
    attributes: { 'gen_ai.operation.name': 'execute_tool', 'gen_ai.tool.name': name, 'gen_ai.tool.type': 'function', ...(session ? { 'session.id': session } : {}) },
  }, async span => {
    try {
      const result = await operation();
      if (result?.isError || Number(result?.status) >= 400) span.setStatus({ code: SpanStatusCode.ERROR });
      return result;
    } catch (error) {
      span.setAttribute('error.type', error.name || 'Error');
      span.setStatus({ code: SpanStatusCode.ERROR });
      throw error;
    } finally { span.end(); }
  });
}
