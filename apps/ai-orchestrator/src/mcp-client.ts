import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { env } from './env.js';
import type { ToolSpec } from './llm.js';

export interface UserCreds {
  authorization: string;
  companyId: string;
}

/** Abre una sesión MCP con las credenciales del USUARIO (BR-AI-001) y canal de auditoría "ai". */
export async function withMcp<T>(creds: UserCreds, fn: (c: Client) => Promise<T>, url = env.mcpUrl): Promise<T> {
  const client = new Client({ name: 'cuadra-ai-orchestrator', version: '0.1.0' });
  const headers: Record<string, string> = { Authorization: creds.authorization, 'X-Company-Id': creds.companyId };
  if (env.internalToken) {
    headers['X-Cuadra-Channel'] = 'ai';
    headers['X-Cuadra-Internal'] = env.internalToken;
  }
  await client.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers } }));
  try {
    return await fn(client);
  } finally {
    await client.close();
  }
}

export async function listToolSpecs(c: Client): Promise<ToolSpec[]> {
  const { tools } = await c.listTools();
  return tools.map((t) => ({ name: t.name, description: t.description ?? '', parameters: t.inputSchema as Record<string, unknown> }));
}

export async function callTool(c: Client, name: string, args: Record<string, unknown>) {
  const r = await c.callTool({ name, arguments: args });
  const text = (r.content as Array<{ type: string; text?: string }>).map((x) => x.text ?? '').join('');
  let data: unknown = text;
  try {
    data = JSON.parse(text);
  } catch {
    /* texto plano */
  }
  return { ok: !r.isError, data };
}
