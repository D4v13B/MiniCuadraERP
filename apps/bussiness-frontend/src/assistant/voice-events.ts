/**
 * Modo llamada (SPEC-08): lógica pura del data channel, sin WebRTC ni React (testeable como chat-state.ts).
 *
 * Protocolo GPT-Live (ver apps/ai-orchestrator/src/voice.ts):
 * - llamada a función: `response.event` cuyo envelope trae `response.output_item.done` con
 *   `item = { type: 'function_call', call_id, name, arguments }`;
 * - resultado: `response.item.create` con `item = { type: 'function_call_output', call_id, output }` y luego `response.create`;
 * - transcripciones: `session.input_transcript.delta` (usuario) y `session.output_transcript.delta` (asistente),
 *   sin evento de fin de turno: los turnos se agrupan por cambio de hablante.
 *
 * Plan B (`VOICE_PROVIDER=realtime`): se toleran los nombres equivalentes de la Realtime API
 * (`response.output_item.done` sin envelope, `*.audio_transcript.delta`) y el resultado se envía con `conversation.item.create`.
 * La UI no decide nada de negocio: solo reenvía lo que responde POST /api/ai/voice/tool-call.
 */

export type VoiceRole = 'user' | 'assistant';
export type VoiceProviderName = 'live' | 'realtime' | 'fake';

export type VoiceAction =
  | { kind: 'transcript'; role: VoiceRole; delta: string }
  | { kind: 'function_call'; callId: string; name: string; arguments: string }
  | { kind: 'ignore' };

const IGNORE: VoiceAction = { kind: 'ignore' };

const USER_TRANSCRIPT = new Set(['session.input_transcript.delta', 'conversation.item.input_audio_transcription.delta']);
const ASSISTANT_TRANSCRIPT = new Set(['session.output_transcript.delta', 'response.output_audio_transcript.delta', 'response.audio_transcript.delta']);

function asObject(v: unknown): Record<string, unknown> | null {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

function functionCallFrom(ev: Record<string, unknown>): VoiceAction {
  const item = asObject(ev.item);
  if (!item || item.type !== 'function_call') return IGNORE;
  const { call_id: callId, name, arguments: args } = item;
  if (typeof callId !== 'string' || !callId || typeof name !== 'string' || !name) return IGNORE;
  return { kind: 'function_call', callId, name, arguments: typeof args === 'string' ? args : args === undefined ? '{}' : JSON.stringify(args) };
}

/** Traduce un mensaje del data channel (texto JSON u objeto) a una acción. Nunca lanza. */
export function dispatchVoiceEvent(raw: unknown): VoiceAction {
  let ev: Record<string, unknown> | null;
  if (typeof raw === 'string') {
    try {
      ev = asObject(JSON.parse(raw));
    } catch {
      return IGNORE;
    }
  } else ev = asObject(raw);
  if (!ev || typeof ev.type !== 'string') return IGNORE;

  if (USER_TRANSCRIPT.has(ev.type) || ASSISTANT_TRANSCRIPT.has(ev.type)) {
    if (typeof ev.delta !== 'string' || !ev.delta) return IGNORE;
    return { kind: 'transcript', role: USER_TRANSCRIPT.has(ev.type) ? 'user' : 'assistant', delta: ev.delta };
  }
  if (ev.type === 'response.event') {
    const inner = asObject(ev.event);
    return inner?.type === 'response.output_item.done' ? functionCallFrom(inner) : IGNORE;
  }
  if (ev.type === 'response.output_item.done') return functionCallFrom(ev);
  return IGNORE;
}

// ---------------------------------------------------------------------------
// Turnos de la transcripción

export interface VoiceTurn {
  id: string;
  role: VoiceRole;
  text: string;
  /** ISO-8601 del primer fragmento del turno. */
  at: string;
}

/** Agrega un fragmento: mismo hablante que el último turno → se concatena; si cambia → turno nuevo. */
export function appendTranscript(turns: VoiceTurn[], role: VoiceRole, delta: string, now: Date): VoiceTurn[] {
  if (!delta) return turns;
  const last = turns[turns.length - 1];
  if (last && last.role === role) return [...turns.slice(0, -1), { ...last, text: last.text + delta }];
  return [...turns, { id: `t${turns.length + 1}`, role, text: delta, at: now.toISOString() }];
}

/** Límites de POST /voice/transcript (VoiceTranscriptInput): texto 1..4000 y 1..50 turnos por solicitud. */
export const TRANSCRIPT_MAX_TEXT = 4000;
export const TRANSCRIPT_MAX_TURNS = 50;

export type TranscriptTurnPayload = { role: VoiceRole; text: string; at: string };

/** Turnos listos para enviar, en lotes que respetan los límites del endpoint (vacíos descartados). */
export function transcriptBatches(turns: VoiceTurn[]): TranscriptTurnPayload[][] {
  const clean = turns.map((t) => ({ role: t.role, text: t.text.trim().slice(0, TRANSCRIPT_MAX_TEXT), at: t.at })).filter((t) => t.text.length > 0);
  const out: TranscriptTurnPayload[][] = [];
  for (let i = 0; i < clean.length; i += TRANSCRIPT_MAX_TURNS) out.push(clean.slice(i, i + TRANSCRIPT_MAX_TURNS));
  return out;
}

// ---------------------------------------------------------------------------
// Tool calls

/** Respuesta de POST /api/ai/voice/tool-call (SPEC-03). */
export type VoiceToolCallResult =
  | { status: 'ok'; output: string }
  | { status: 'pending_confirmation'; toolCallId: string; tool?: string; args?: Record<string, unknown> }
  | { status: 'error'; code: string; detail: string };

/**
 * Lo que se reenvía al modelo como `output` de la función. En pending_confirmation solo viaja
 * {status, toolCallId}: los argumentos se muestran en la tarjeta de confirmación, no se devuelven a la voz.
 */
export function toolOutputForModel(r: VoiceToolCallResult): string {
  switch (r.status) {
    case 'ok':
      return JSON.stringify({ status: 'ok', output: r.output });
    case 'pending_confirmation':
      return JSON.stringify({ status: 'pending_confirmation', toolCallId: r.toolCallId });
    default:
      return JSON.stringify({ status: 'error', code: r.code, detail: r.detail });
  }
}

/** Eventos de cliente que entregan el resultado de una función y piden al modelo que continúe. */
export function toolResultEvents(provider: VoiceProviderName, callId: string, output: string): Record<string, unknown>[] {
  const item = { type: 'function_call_output', call_id: callId, output };
  const create = provider === 'realtime' ? { type: 'conversation.item.create', item } : { type: 'response.item.create', item };
  return [create, { type: 'response.create' }];
}

// ---------------------------------------------------------------------------
// Configuración

export const DEFAULT_VOICE_MAX_SECONDS = 600;

/** El botón Llamar solo aparece con VITE_VOICE_ENABLED=true (sin definir = oculto). */
export function isVoiceEnabled(flag: string | boolean | undefined): boolean {
  if (typeof flag === 'boolean') return flag;
  return ['true', '1', 'yes', 'on'].includes((flag ?? '').trim().toLowerCase());
}

/** mm:ss para el cronómetro. */
export function formatDuration(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}
