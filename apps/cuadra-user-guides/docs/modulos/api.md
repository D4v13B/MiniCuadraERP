# API e integraciones

## API REST
Documentación interactiva en `/docs` (OpenAPI 3.1). Autentíquese con `Authorization: Bearer <JWT>` o `X-API-Key: ck_...`, y elija la empresa con `X-Company-Id`. Los errores siguen el formato `application/problem+json` con un `code` estable (por ejemplo `insufficient_stock` o `period_closed`).

## MCP (Model Context Protocol)
`cuadra-mcp` expone el ERP a agentes de IA con los mismos permisos de la credencial. Para Claude Desktop u otro cliente MCP use el transporte stdio:

```json
{ "mcpServers": { "cuadra": { "command": "pnpm", "args": ["--filter", "@cuadra/mcp", "stdio"], "env": { "CUADRA_API_KEY": "ck_..." } } } }
```

Las tools de escritura están marcadas como destructivas para que el cliente pida confirmación. Las acciones de un cliente externo por stdio quedan en auditoría con el canal `api_key` (la credencial usada) y con los permisos de esa key.
