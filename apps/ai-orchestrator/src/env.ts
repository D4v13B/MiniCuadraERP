import { REPO_ROOT } from '@cuadra/db';
import path from 'node:path';

export const env = {
  port: Number(process.env.AI_PORT ?? 4100),
  apiBaseUrl: process.env.API_BASE_URL ?? 'http://localhost:4000',
  mcpUrl: process.env.MCP_URL ?? 'http://localhost:4200/mcp',
  frontendUrl: process.env.FRONTEND_URL ?? 'http://localhost:5173',
  internalToken: process.env.INTERNAL_SERVICE_TOKEN ?? '',
  jwtSecret: process.env.JWT_SECRET ?? '',
  provider: (process.env.AI_PROVIDER ?? (process.env.OPENAI_API_KEY ? 'openai' : 'fake')) as 'openai' | 'fake',
  openaiKey: process.env.OPENAI_API_KEY ?? '',
  chatModel: process.env.OPENAI_CHAT_MODEL ?? 'gpt-4o-mini',
  embeddingModel: process.env.OPENAI_EMBEDDING_MODEL ?? 'text-embedding-3-small',
  dailyTokenLimit: Number(process.env.AI_DAILY_TOKEN_LIMIT ?? 200_000),
  requestsPerMinute: Number(process.env.AI_REQUESTS_PER_MINUTE ?? 20),
  redisUrl: process.env.REDIS_URL,
  maxToolIterations: 5,
  guidesDir: process.env.GUIDES_DIR ?? path.join(REPO_ROOT, 'apps/cuadra-user-guides/docs'),
};
