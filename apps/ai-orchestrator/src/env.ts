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
  // SPEC-08: Astra por defecto (AI_CHAT_MODEL es el nombre de la spec; OPENAI_CHAT_MODEL se mantiene por compatibilidad)
  chatModel: process.env.OPENAI_CHAT_MODEL ?? process.env.AI_CHAT_MODEL ?? 'gpt-6.3-astra',
  embeddingModel: process.env.OPENAI_EMBEDDING_MODEL ?? 'text-embedding-3-small',
  dailyTokenLimit: Number(process.env.AI_DAILY_TOKEN_LIMIT ?? 200_000),
  requestsPerMinute: Number(process.env.AI_REQUESTS_PER_MINUTE ?? 20),
  redisUrl: process.env.REDIS_URL,
  maxToolIterations: 5,
  // SPEC-08 — modo llamada
  voiceProvider: (process.env.VOICE_PROVIDER === 'realtime' ? 'realtime' : 'live') as 'live' | 'realtime',
  voiceModel: process.env.VOICE_MODEL ?? (process.env.VOICE_PROVIDER === 'realtime' ? 'gpt-realtime-2.1' : 'gpt-live-1.1'),
  voiceDelegateModel: process.env.VOICE_DELEGATE_MODEL ?? 'gpt-6.3-astra',
  voiceName: process.env.VOICE_NAME ?? 'luciernaga',
  voiceMaxSeconds: Number(process.env.VOICE_MAX_SECONDS ?? 600),
  /** BR-AI-004: 1 min de voz = N tokens de ai_usage. N es TBD (lo fija el director); 0 = no se descuenta. */
  voiceTokensPerMinute: Number(process.env.VOICE_TOKENS_PER_MINUTE ?? 0),
  guidesDir: process.env.GUIDES_DIR ?? path.join(REPO_ROOT, 'apps/cuadra-user-guides/docs'),
};
