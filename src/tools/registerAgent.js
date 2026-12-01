import { z } from 'zod';
import { wrapTool } from './wrapTool.js';
import { getToolsArray, getTool } from '../utils/toolUtils.js';
import { processMcpMessage } from '../services/mcpMessageHandler.js';
import { runAgent } from '../../products/chat/engine.mjs';
import { traceModel } from '../../products/chat/telemetry.mjs';

/** Optional backend agent; executes the same approved tools as an MCP client. */
export function registerAgent(server, toolMap, instructions = '') {
  if (process.env.ENABLE_AGENT_MODE !== 'true') return;
  const tool = wrapTool({
    name: 'run-agent',
    description: 'Run a bounded Bedrock agent against this connection’s approved API tools. Writes require explicit activation and the API user’s permissions.',
    schema: z.object({ prompt: z.string().min(1).max(8000), read_only: z.boolean().default(true), activated: z.boolean().default(false) }),
    handler: async ({ prompt, read_only, activated }) => {
      const { BedrockRuntimeClient, ConverseCommand } = await import('@aws-sdk/client-bedrock-runtime');
      const availableTools = getToolsArray(toolMap).filter(t => !/(?:^run-agent$|agent[-_]?runs?|automation)/i.test(t.name)
        && (!read_only && activated || /^(read|search|list|get)[-_]/.test(t.name)));
      if (!availableTools.length) {
        return { isError: true, content: [{ type: 'text', text: 'No approved API tools are available for this request. Check the CMS connection, API credential and permitted tools.' }] };
      }
      const client = new BedrockRuntimeClient({ maxAttempts: 2 });
      const mcp = {
        allowWrites: false,
        async tools() {
          return getToolsArray(toolMap).filter(t => !/(?:^run-agent$|agent[-_]?runs?|automation)/i.test(t.name)
            && (this.allowWrites || /^(read|search|list|get)[-_]/.test(t.name)));
        },
        async call(method, params) {
          if (method !== 'tools/call' || /(?:^run-agent$|agent[-_]?runs?|automation)/i.test(params.name) || !getTool(toolMap, params.name)) throw new Error('Unavailable agent tool.');
          const result = await processMcpMessage({ jsonrpc: '2.0', id: 1, method, params }, toolMap);
          if (result.error) throw new Error('The API tool could not complete this request.');
          return result.result;
        },
      };
      const result = await runAgent({ prompt, type: read_only ? 'chat' : 'autonomous', activated }, {
        converse: p => traceModel(p.modelId, () => client.send(new ConverseCommand(p))), mcp,
        modelId: process.env.AGENT_MODEL_ID || 'us.amazon.nova-2-lite-v1:0',
        instruction: instructions || 'Use the approved API tools. Verify created records. Never invent identifiers or publish or delete content unless explicitly requested.',
        allowAutonomous: true,
      });
      return { content: [{ type: 'text', text: result.text }], structuredContent: { text: result.text, usage: result.usage } };
    },
  });
  server.registerTool(tool.name, { description: tool.description, inputSchema: tool.schema.shape }, tool.handler);
  toolMap.set(tool.name, tool);
}
