import { createAiApp } from './app.js';
import { env } from './env.js';
import { getProvider } from './llm.js';

if (!env.jwtSecret || !env.internalToken) {
  console.error('Faltan JWT_SECRET o INTERNAL_SERVICE_TOKEN (ejecute pnpm setup:env)');
  process.exit(1);
}
createAiApp().listen(env.port, () => console.log(`ai-orchestrator en http://localhost:${env.port}/api/ai (proveedor: ${getProvider().name})`));
