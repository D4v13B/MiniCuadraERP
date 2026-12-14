#!/usr/bin/env -S npx tsx
/**
 * Transporte stdio para clientes MCP externos (p. ej. Claude Desktop).
 * Usa CUADRA_API_KEY: la API aplica los permisos de esa key (BR-RBAC-003).
 */
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { buildServer } from './server.js';

const apiKey = process.env.CUADRA_API_KEY;
if (!apiKey) {
  console.error('Defina CUADRA_API_KEY (créela en Administración → API keys)');
  process.exit(1);
}
const server = buildServer({ apiKey, channel: 'mcp' });
await server.connect(new StdioServerTransport());
