import { context, propagation, trace, SpanKind, SpanStatusCode } from '@opentelemetry/api';

const tracer = trace.getTracer('solodev.agentcore.chat');
async function traced(name, attributes, operation, parent = context.active(), kind = SpanKind.INTERNAL) {
  const session = propagation.getBaggage(parent)?.getEntry('session.id')?.value;
  if (session) attributes = { ...attributes, 'session.id': session, 'gen_ai.conversation.id': session };
  return tracer.startActiveSpan(name, { attributes, kind }, parent, async span => {
    try { return await operation(span); }
    catch (error) {
      span.setAttribute('error.type', error.name || 'Error');
      span.setStatus({ code: SpanStatusCode.ERROR });
      throw error;
    } finally { span.end(); }
  });
}

export function traceInvocation(session, headers, operation) {
  const parent = propagation.extract(context.active(), headers);
  const baggage = (propagation.getBaggage(parent) || propagation.createBaggage()).setEntry('session.id', { value: session });
  return traced(`invoke_agent ${process.env.AGENT_NAME || 'Solodev Chat'}`, {
    'gen_ai.operation.name': 'invoke_agent',
    'gen_ai.agent.name': process.env.AGENT_NAME || 'Solodev Chat',
    'gen_ai.conversation.id': session,
    'session.id': session,
  }, operation, propagation.setBaggage(parent, baggage));
}

export function traceModel(modelId, operation) {
  return traced(`chat ${modelId}`, {
    'gen_ai.operation.name': 'chat',
    'gen_ai.provider.name': 'aws.bedrock',
    'gen_ai.request.model': modelId,
  }, async span => {
    const response = await operation();
    if (Number.isSafeInteger(response.usage?.inputTokens)) span.setAttribute('gen_ai.usage.input_tokens', response.usage.inputTokens);
    if (Number.isSafeInteger(response.usage?.outputTokens)) span.setAttribute('gen_ai.usage.output_tokens', response.usage.outputTokens);
    if (response.$metadata?.requestId) span.setAttribute('aws.request_id', response.$metadata.requestId);
    return response;
  }, context.active(), SpanKind.CLIENT);
}

export function traceMcp(method, params, operation) {
  const tool = method === 'tools/call' ? params?.name : null;
  return traced(tool ? `execute_tool ${tool}` : `mcp ${method}`, {
    'rpc.system': 'jsonrpc', 'rpc.method': method,
    ...(tool ? { 'gen_ai.operation.name': 'execute_tool', 'gen_ai.tool.name': tool, 'gen_ai.tool.type': 'function' } : {}),
  }, async span => {
    const response = await operation();
    if (response?.isError) span.setStatus({ code: SpanStatusCode.ERROR });
    return response;
  }, context.active(), SpanKind.CLIENT);
}
