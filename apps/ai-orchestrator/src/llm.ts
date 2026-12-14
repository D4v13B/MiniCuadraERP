import OpenAI from 'openai';
import crypto from 'node:crypto';
import { env } from './env.js';

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | null;
  tool_calls?: Array<{ id: string; type: 'function'; function: { name: string; arguments: string } }>;
  tool_call_id?: string;
}

export interface ToolSpec {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export type LlmEvent =
  | { type: 'token'; text: string }
  | { type: 'tool_calls'; calls: Array<{ id: string; name: string; arguments: string }> }
  | { type: 'usage'; tokens: number };

/** ADR-07: interfaz de proveedor para poder cambiar de LLM sin tocar el orquestador. */
export interface LlmProvider {
  name: string;
  chat(messages: ChatMessage[], tools: ToolSpec[], signal?: AbortSignal): AsyncIterable<LlmEvent>;
  embed(texts: string[]): Promise<number[][]>;
}

/**
 * Familias que solo aceptan temperature = 1 (la API devuelve 400 con otro valor).
 * Verificado el 14-dic-2026 con gpt-6.3-astra (SPEC-08, V2); se incluyen las familias de razonamiento
 * con la misma restricción documentada (o1/o3/o4, gpt-5+).
 */
const FIXED_TEMPERATURE = /^(o\d|gpt-(?:[5-9]|\d{2,}))/i;

export function supportsTemperature(model: string): boolean {
  return !FIXED_TEMPERATURE.test(model);
}

/**
 * Parámetros de Chat Completions según el modelo (SPEC-08, V2):
 * - siempre `max_completion_tokens` (Astra rechaza `max_tokens`; gpt-4o-mini acepta ambos);
 * - `temperature: 0.2` solo si el modelo la admite; si no, se omite (vale 1).
 * Los modelos de temperatura fija pueden razonar antes de responder, por eso reciben más presupuesto.
 */
export function chatCompletionParams(model: string): { model: string; max_completion_tokens: number; temperature?: number } {
  if (supportsTemperature(model)) return { model, temperature: 0.2, max_completion_tokens: 900 };
  return { model, max_completion_tokens: 4000 };
}

export class OpenAiProvider implements LlmProvider {
  name = 'openai';
  private client = new OpenAI({ apiKey: env.openaiKey });

  async *chat(messages: ChatMessage[], tools: ToolSpec[], signal?: AbortSignal): AsyncIterable<LlmEvent> {
    const stream = await this.client.chat.completions.create(
      {
      ...chatCompletionParams(env.chatModel),
      stream: true,
      stream_options: { include_usage: true },
      messages: messages as never,
      ...(tools.length ? { tools: tools.map((t) => ({ type: 'function' as const, function: t })), tool_choice: 'auto' as const } : {}),
      },
      { signal },
    );
    let finish: string | null = null;
    const calls = new Map<number, { id: string; name: string; arguments: string }>();
    for await (const chunk of stream) {
      const delta = chunk.choices[0]?.delta;
      if (delta?.content) yield { type: 'token', text: delta.content };
      for (const tc of delta?.tool_calls ?? []) {
        const cur = calls.get(tc.index) ?? { id: '', name: '', arguments: '' };
        if (tc.id) cur.id = tc.id;
        if (tc.function?.name) cur.name += tc.function.name;
        if (tc.function?.arguments) cur.arguments += tc.function.arguments;
        calls.set(tc.index, cur);
      }
      if (chunk.choices[0]?.finish_reason) finish = chunk.choices[0].finish_reason;
      if (chunk.usage) yield { type: 'usage', tokens: chunk.usage.total_tokens };
    }
    // Argumentos truncados por longitud no se ejecutan; máximo 5 tools en paralelo por iteración
    if (calls.size && finish !== 'length') yield { type: 'tool_calls', calls: [...calls.values()].slice(0, 5) };
  }

  async embed(texts: string[]): Promise<number[][]> {
    const r = await this.client.embeddings.create({ model: env.embeddingModel, input: texts });
    return r.data.map((d) => d.embedding);
  }
}

/**
 * Proveedor determinista para pruebas y CI (sin clave ni red).
 * - embed: bolsa de palabras con hashing a 1536 dimensiones (similitud léxica real).
 * - chat: reglas simples que imitan el uso de tools del LLM.
 */
export class FakeProvider implements LlmProvider {
  name = 'fake';

  async embed(texts: string[]) {
    return texts.map((t) => {
      const v = new Array(1536).fill(0);
      for (const w of normalize(t)) v[crypto.createHash('md5').update(w).digest().readUInt32BE(0) % 1536] += 1;
      const norm = Math.sqrt(v.reduce((s, x) => s + x * x, 0)) || 1;
      return v.map((x) => x / norm);
    });
  }

  async *chat(messages: ChatMessage[], tools: ToolSpec[], _signal?: AbortSignal): AsyncIterable<LlmEvent> {
    const last = messages[messages.length - 1];
    const has = (n: string) => tools.some((t) => t.name === n);
    if (last.role === 'user') {
      const text = String(last.content).toLowerCase();
      const m = /crea(?:r)? (?:el |un )?cliente ([^.,\n]+)/.exec(text);
      if (m && has('create_third_party')) {
        yield { type: 'tool_calls', calls: [{ id: `call_${Date.now()}`, name: 'create_third_party', arguments: JSON.stringify({ name: m[1].trim().replace(/\b\w/g, (c) => c.toUpperCase()), kind: 'customer' }) }] };
        return;
      }
      if (text.includes('balance de prueba') && has('get_trial_balance')) {
        yield { type: 'tool_calls', calls: [{ id: `call_${Date.now()}`, name: 'get_trial_balance', arguments: '{}' }] };
        return;
      }
    }
    const reply = last.role === 'tool' ? `Resultado obtenido: ${String(last.content).slice(0, 200)}` : 'Según la documentación [1], siga los pasos indicados.';
    for (const w of reply.split(/(?<= )/)) yield { type: 'token', text: w };
    yield { type: 'usage', tokens: 50 };
  }
}

const STOP = new Set(['el', 'la', 'los', 'las', 'de', 'del', 'un', 'una', 'y', 'o', 'en', 'que', 'se', 'a', 'por', 'para', 'con', 'como', 'es', 'al', 'lo', 'su']);
function normalize(t: string): string[] {
  return t
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .split(/[^a-z0-9ñ]+/)
    .filter((w) => w.length > 2 && !STOP.has(w))
    .map((w) => w.replace(/(es|s)$/, '').replace(/(ar|er|ir|a|o)$/, ''));
}

let provider: LlmProvider | undefined;
export function getProvider(): LlmProvider {
  provider ??= env.provider === 'openai' ? new OpenAiProvider() : new FakeProvider();
  return provider;
}
export function setProvider(p: LlmProvider) {
  provider = p;
}
