import express from 'express';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { buildServer } from './server.js';
import { env } from './env.js';
import type { Credentials } from './api-client.js';

function safeEqual(a: string, b: string) {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

/** Streamable HTTP sin estado: un servidor MCP por solicitud, autenticado con las credenciales entrantes. */
export function createMcpApp() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));
  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', service: 'cuadra-mcp' });
  });

  app.post('/mcp', async (req, res) => {
    const authorization = req.header('authorization');
    const apiKey = req.header('x-api-key');
    if (!authorization && !apiKey) {
      res.status(401).json({ jsonrpc: '2.0', error: { code: -32001, message: 'Se requiere Authorization o X-API-Key' }, id: null });
      return;
    }
    const internal = req.header('x-cuadra-internal');
    const fromOrchestrator = !!internal && !!env.internalToken && safeEqual(internal, env.internalToken) && req.header('x-cuadra-channel') === 'ai';
    const creds: Credentials = { authorization, apiKey, companyId: req.header('x-company-id'), channel: fromOrchestrator ? 'ai' : 'mcp' };

    const server = buildServer(creds);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    res.on('close', () => {
      void transport.close();
      void server.close();
    });
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  });

  const notAllowed = (_req: express.Request, res: express.Response) => {
    res.status(405).json({ jsonrpc: '2.0', error: { code: -32000, message: 'Método no permitido (servidor sin estado)' }, id: null });
  };
  app.get('/mcp', notAllowed);
  app.delete('/mcp', notAllowed);
  return app;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  createMcpApp().listen(env.port, () => console.log(`cuadra-mcp (Streamable HTTP) en http://localhost:${env.port}/mcp`));
}
