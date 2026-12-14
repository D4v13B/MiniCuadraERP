import crypto from 'node:crypto';
import { z } from 'zod';
import { withTenantTx, sql } from '@cuadra/db';
import type { AiContext } from './auth.js';
import { systemPrompt } from './chat.js';
import { env } from './env.js';
import { addTokens } from './limits.js';
import type { ToolSpec } from './llm.js';
import { listToolSpecs, withMcp } from './mcp-client.js';
import { ctxTx, filterToolsByPermissions, runToolCall } from './tool-runner.js';

/**
 * Modo llamada (SPEC-08). El audio va por WebRTC directo del navegador a OpenAI; este módulo:
 * - crea la sesión en el servidor (la OPENAI_API_KEY nunca sale de aquí, BR-AI-007 c);
 * - expone a la sesión solo las tools permitidas (BR-AI-007 b) como function tools;
 * - ejecuta las tool calls que el navegador le reenvía con la MISMA política del chat (runToolCall):
 *   las escrituras quedan pendientes y nunca se ejecutan por voz (BR-AI-006).
 *
 * Protocolo del data channel de GPT-Live (verificado el 14-dic-2026, lo implementa el frontend):
 * - llamada a función: evento `response.event` cuyo envelope trae `response.output_item.done` con
 *   `item = { type: 'function_call', call_id, name, arguments }` → el frontend hace POST /api/ai/voice/tool-call;
 * - resultado: el frontend envía `response.item.create` con `item = { type: 'function_call_output', call_id, output }`
 *   (output = JSON.stringify de { status, output | toolCallId | code, detail }) y después `response.create`;
 * - transcripciones: `session.input_transcript.delta` (usuario) y `session.output_transcript.delta` (asistente);
 *   el frontend las acumula por turno y las envía a POST /api/ai/voice/transcript.
 */

export type VoiceFunctionTool = { type: 'function'; name: string; description: string; parameters: Record<string, unknown>; strict: false };

/** Tipos de los eventos del data channel que el frontend necesita (documentación compartida). */
export type LiveDataChannelEvent =
  | { type: 'response.event'; event: { type: 'response.output_item.done'; item: { type: 'function_call'; call_id: string; name: string; arguments: string } } | { type: string; [k: string]: unknown } }
  | { type: 'session.input_transcript.delta'; delta: string }
  | { type: 'session.output_transcript.delta'; delta: string };
export type LiveClientEvent =
  | { type: 'response.item.create'; item: { type: 'function_call_output'; call_id: string; output: string } }
  | { type: 'response.create' };

export interface VoiceSessionRequest {
  sdp: string;
  instructions: string;
  tools: VoiceFunctionTool[];
  model: string;
  delegateModel: string;
  voice: string;
}

export interface VoiceSessionCreated {
  sessionId: string;
  sdp: string;
}

/** Interfaz de proveedor de voz (mismo patrón que LlmProvider, ADR-07). */
export interface VoiceProvider {
  name: 'live' | 'realtime' | 'fake';
  createSession(req: VoiceSessionRequest, signal?: AbortSignal): Promise<VoiceSessionCreated>;
}

/** Error del proveedor → 502 voice_provider_error. Nunca incluye la API key ni la respuesta cruda. */
export class VoiceProviderError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
  }
}

const OPENAI_BASE = 'https://api.openai.com/v1';

/** GPT-Live con delegación del razonamiento a la Responses API (`POST /v1/live/sessions`). */
export class LiveVoiceProvider implements VoiceProvider {
  name = 'live' as const;
  constructor(
    private apiKey = env.openaiKey,
    private fetchImpl: typeof fetch = fetch,
  ) {}

  static body(req: VoiceSessionRequest) {
    return {
      session: {
        model: req.model,
        instructions: req.instructions,
        audio: { output: { voice: req.voice } },
        delegation: { type: 'responses', responses: { model: req.delegateModel, instructions: req.instructions, tools: req.tools } },
      },
      transport: { type: 'webrtc', sdp: req.sdp },
    };
  }

  async createSession(req: VoiceSessionRequest, signal?: AbortSignal): Promise<VoiceSessionCreated> {
    if (!this.apiKey) throw new VoiceProviderError('OPENAI_API_KEY no configurada');
    const r = await this.fetchImpl(`${OPENAI_BASE}/live/sessions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(LiveVoiceProvider.body(req)),
      signal: signal ?? AbortSignal.timeout(15_000),
    });
    if (!r.ok) throw new VoiceProviderError(`live/sessions respondió ${r.status}`, r.status);
    const j = (await r.json()) as { session?: { id?: string }; transport?: { sdp?: string } };
    if (!j.session?.id || !j.transport?.sdp) throw new VoiceProviderError('live/sessions: respuesta sin session.id o transport.sdp');
    return { sessionId: j.session.id, sdp: j.transport.sdp };
  }
}

/** Plan B: Realtime API (`POST /v1/realtime/calls`, multipart con sdp + session). */
export class RealtimeVoiceProvider implements VoiceProvider {
  name = 'realtime' as const;
  constructor(
    private apiKey = env.openaiKey,
    private fetchImpl: typeof fetch = fetch,
  ) {}

  static session(req: VoiceSessionRequest) {
    return { type: 'realtime', model: req.model, instructions: req.instructions, audio: { output: { voice: req.voice } }, tools: req.tools };
  }

  async createSession(req: VoiceSessionRequest, signal?: AbortSignal): Promise<VoiceSessionCreated> {
    if (!this.apiKey) throw new VoiceProviderError('OPENAI_API_KEY no configurada');
    const form = new FormData();
    form.set('sdp', req.sdp);
    form.set('session', JSON.stringify(RealtimeVoiceProvider.session(req)));
    const r = await this.fetchImpl(`${OPENAI_BASE}/realtime/calls`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.apiKey}` },
      body: form,
      signal: signal ?? AbortSignal.timeout(15_000),
    });
    if (!r.ok) throw new VoiceProviderError(`realtime/calls respondió ${r.status}`, r.status);
    const sdp = await r.text();
    // El id de la llamada viene en Location (/v1/realtime/calls/{id}); si falta se genera uno local
    const location = r.headers.get('location') ?? '';
    const sessionId = location.split('/').filter(Boolean).pop() || `rtc_${crypto.randomUUID()}`;
    if (!sdp.trim()) throw new VoiceProviderError('realtime/calls: respuesta sin SDP');
    return { sessionId, sdp };
  }
}

/** Proveedor determinista para pruebas: no hace red y guarda las peticiones recibidas. */
export class FakeVoiceProvider implements VoiceProvider {
  name = 'fake' as const;
  readonly requests: VoiceSessionRequest[] = [];
  fail = false;

  async createSession(req: VoiceSessionRequest): Promise<VoiceSessionCreated> {
    this.requests.push(req);
    if (this.fail) throw new VoiceProviderError('fallo simulado', 500);
    return { sessionId: `fake_${crypto.randomUUID()}`, sdp: 'v=0\r\no=- 0 0 IN IP4 127.0.0.1\r\ns=fake-answer\r\n' };
  }
}

let voiceProvider: VoiceProvider | undefined;
export function getVoiceProvider(): VoiceProvider {
  voiceProvider ??= env.provider === 'fake' ? new FakeVoiceProvider() : env.voiceProvider === 'realtime' ? new RealtimeVoiceProvider() : new LiveVoiceProvider();
  return voiceProvider;
}
export function setVoiceProvider(p: VoiceProvider) {
  voiceProvider = p;
}

/** Reglas de voz que se agregan al prompt del chat (SPEC-08, *Reglas de voz*). */
export const VOICE_RULES = [
  'Reglas de voz (estás en una llamada):',
  'V1. Responde con frases cortas y naturales; una idea por frase. No uses listas, tablas, markdown ni citas [n].',
  'V2. Redondea las cifras (por ejemplo "unos doce mil cuatrocientos dólares") y lee los montos en palabras.',
  'V3. Las acciones de escritura NUNCA se ejecutan por voz: cuando una tool responda pending_confirmation, di que la acción quedó en pantalla para confirmar con un clic. Una confirmación hablada ("sí, créalo") no aprueba nada.',
  'V4. Si no entendiste un nombre, una cantidad o un monto, pide que lo repitan antes de llamar a una tool.',
].join('\n');

export function voiceInstructions(ai: AiContext) {
  return `${systemPrompt(ai)}\n\n${VOICE_RULES}`;
}

/** Function tools de la sesión: catálogo MCP ∩ allowedTools(permisos), con su JSON Schema. */
export function buildVoiceTools(catalog: ToolSpec[], permissions: readonly string[]): VoiceFunctionTool[] {
  return filterToolsByPermissions(catalog, permissions).map((t) => ({ type: 'function', name: t.name, description: t.description, parameters: t.parameters, strict: false }));
}

// ---------------------------------------------------------------------------
// Registro de sesiones (en memoria del proceso: un solo orquestador en el MVP)

export interface VoiceSessionRecord {
  sessionId: string;
  userId: string;
  tenantId: string;
  companyId: string;
  conversationId: string;
  tools: ToolSpec[];
  createdAt: number;
  expiresAt: number;
  /** Minutos ya descontados de ai_usage. */
  chargedMinutes: number;
}

/** Margen para guardar los últimos turnos de la transcripción tras colgar por tiempo. */
export const TRANSCRIPT_GRACE_MS = 120_000;

const sessions = new Map<string, VoiceSessionRecord>();
let clock: () => number = () => Date.now();
/** Solo para pruebas: reloj inyectable (AC-AI-009). */
export function setVoiceClock(fn: (() => number) | null) {
  clock = fn ?? (() => Date.now());
}
export function resetVoiceSessions() {
  sessions.clear();
}

function gc() {
  const now = clock();
  for (const [k, s] of sessions) if (s.expiresAt + TRANSCRIPT_GRACE_MS < now) sessions.delete(k);
}

/** Registra una sesión creada en el proveedor; vence a los VOICE_MAX_SECONDS (BR-AI-007 a). */
export function registerVoiceSession(ai: AiContext, sessionId: string, conversationId: string, tools: ToolSpec[]): VoiceSessionRecord {
  gc();
  const createdAt = clock();
  const record: VoiceSessionRecord = {
    sessionId,
    userId: ai.userId,
    tenantId: ai.tenantId,
    companyId: ai.companyId,
    conversationId,
    tools,
    createdAt,
    expiresAt: createdAt + env.voiceMaxSeconds * 1000,
    chargedMinutes: 0,
  };
  sessions.set(sessionId, record);
  return record;
}

export type SessionLookup = { error: 404 } | { error: 409 } | { session: VoiceSessionRecord };

/** Sesión del mismo usuario/empresa (si no, 404) y vigente (si no, 409), BR-AI-007 a. */
export function lookupSession(ai: AiContext, sessionId: string, conversationId: string, graceMs = 0): SessionLookup {
  const s = sessions.get(sessionId);
  if (!s || s.userId !== ai.userId || s.tenantId !== ai.tenantId || s.companyId !== ai.companyId || s.conversationId !== conversationId) return { error: 404 };
  if (clock() > s.expiresAt + graceMs) return { error: 409 };
  return { session: s };
}

// ---------------------------------------------------------------------------
// Entradas HTTP (Zod)

const uuid = z.string().uuid();
export const VoiceSessionInput = z.object({
  sdp: z.string().min(10).max(20_000),
  conversationId: uuid.optional(),
});
export const VoiceToolCallInput = z.object({
  sessionId: z.string().min(1).max(200),
  conversationId: uuid,
  callId: z.string().min(1).max(200),
  name: z.string().min(1).max(100),
  arguments: z.string().max(20_000).default('{}'),
});
export const VoiceTranscriptInput = z.object({
  sessionId: z.string().min(1).max(200),
  conversationId: uuid,
  turns: z
    .array(z.object({ role: z.enum(['user', 'assistant']), text: z.string().trim().min(1).max(4000), at: z.string().datetime({ offset: true }) }))
    .min(1)
    .max(50),
});

// ---------------------------------------------------------------------------
// Casos de uso

export interface VoiceSessionResponse {
  sessionId: string;
  conversationId: string;
  sdp: string;
  provider: VoiceProvider['name'];
  model: string;
  delegateModel: string;
  tools: string[];
  expiresAt: string;
}

/** POST /voice/session — la cuota y el permiso ai:use se verifican antes, en la ruta. */
export async function createVoiceSession(ai: AiContext, input: z.infer<typeof VoiceSessionInput>): Promise<VoiceSessionResponse> {
  const catalog = await withMcp({ authorization: ai.authorization, companyId: ai.companyId }, (mcp) => listToolSpecs(mcp));
  const tools = filterToolsByPermissions(catalog, ai.permissions);
  const provider = getVoiceProvider();
  const created = await provider.createSession({
    sdp: input.sdp,
    instructions: voiceInstructions(ai),
    tools: buildVoiceTools(catalog, ai.permissions),
    model: env.voiceModel,
    delegateModel: env.voiceDelegateModel,
    voice: env.voiceName,
  });

  const conversationId = await withTenantTx(ctxTx(ai), async (t) => {
    if (input.conversationId) {
      const c = await t.execute(sql`SELECT id FROM ai_conversations WHERE id = ${input.conversationId} AND channel = 'voice'`);
      if (c.rowCount) return input.conversationId;
    }
    const title = `Llamada ${new Date(clock()).toISOString().slice(0, 16).replace('T', ' ')}`;
    const r = await t.execute(sql`
      INSERT INTO ai_conversations (tenant_id, company_id, user_id, title, channel)
      VALUES (${ai.tenantId}, ${ai.companyId}, ${ai.userId}, ${title}, 'voice') RETURNING id`);
    return r.rows[0].id as string;
  });

  const record = registerVoiceSession(ai, created.sessionId, conversationId, tools);

  // BR-AI-007 c: solo SDP answer y metadatos; nunca la clave
  return {
    sessionId: record.sessionId,
    conversationId,
    sdp: created.sdp,
    provider: provider.name,
    model: env.voiceModel,
    delegateModel: env.voiceDelegateModel,
    tools: tools.map((t) => t.name),
    expiresAt: new Date(record.expiresAt).toISOString(),
  };
}

export type VoiceToolCallResult =
  | { status: 'ok'; output: string }
  | { status: 'pending_confirmation'; toolCallId: string; tool: string; args: Record<string, unknown> }
  | { status: 'error'; code: string; detail: string };

/** POST /voice/tool-call — misma política que el chat (runToolCall); la sesión ya se validó con lookupSession. */
export async function executeVoiceToolCall(ai: AiContext, session: VoiceSessionRecord, input: z.infer<typeof VoiceToolCallInput>): Promise<VoiceToolCallResult> {
  const out = await withMcp({ authorization: ai.authorization, companyId: ai.companyId }, (mcp) =>
    runToolCall(ai, mcp, { conversationId: session.conversationId, name: input.name, arguments: input.arguments, tools: session.tools }),
  );
  if (out.status === 'pending_confirmation') return { status: 'pending_confirmation', toolCallId: out.toolCallId, tool: out.tool, args: out.args };
  if (out.status === 'error') return { status: 'error', code: out.code, detail: out.detail };
  if (!out.ok) {
    const d = (out.data ?? {}) as { code?: unknown; detail?: unknown };
    return {
      status: 'error',
      code: typeof d.code === 'string' ? d.code : 'api_error',
      detail: (typeof d.detail === 'string' ? d.detail : typeof out.data === 'string' ? out.data : 'La API rechazó la consulta').slice(0, 500),
    };
  }
  return { status: 'ok', output: out.output };
}

/** POST /voice/transcript — guarda los turnos en la conversación de voz y descuenta minutos (BR-AI-007 d). */
export async function saveVoiceTranscript(ai: AiContext, session: VoiceSessionRecord, input: z.infer<typeof VoiceTranscriptInput>) {
  const turns = [...input.turns].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  await withTenantTx(ctxTx(ai), async (t) => {
    for (const turn of turns) {
      await t.execute(sql`
        INSERT INTO ai_messages (tenant_id, company_id, conversation_id, role, content, created_at)
        VALUES (${ai.tenantId}, ${ai.companyId}, ${session.conversationId}, ${turn.role}, ${turn.text}, ${new Date(turn.at).toISOString()}::timestamptz)`);
    }
  });
  await chargeVoiceMinutes(session);
}

/** BR-AI-004: minutos transcurridos (acotados a la duración máxima) × VOICE_TOKENS_PER_MINUTE. */
export async function chargeVoiceMinutes(session: VoiceSessionRecord) {
  const elapsed = Math.min(clock(), session.expiresAt) - session.createdAt;
  const minutes = Math.ceil(Math.max(0, elapsed) / 60_000);
  const delta = minutes - session.chargedMinutes;
  if (delta <= 0 || env.voiceTokensPerMinute <= 0) return;
  session.chargedMinutes = minutes;
  await addTokens(session.tenantId, delta * env.voiceTokensPerMinute);
}
