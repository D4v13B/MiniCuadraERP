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

/**
 * Modelos GPT-6+ no admiten function tools en /v1/chat/completions (400 "Function tools with
 * reasoning_effort are not supported"; reasoning_effort 'none' tampoco se acepta). Verificado el
 * 14-dic-2026 con gpt-6.3-astra, gpt-6.2-astra, gpt-6.2-sol y gpt-6.1-terra → van por /v1/responses.
 */
const RESPONSES_ONLY = /^gpt-(?:[6-9]|\d{2,})/i;

export function usesResponsesApi(model: string): boolean {
  return RESPONSES_ONLY.test(model);
}

type ResponsesInputItem =
  | { role: 'user' | 'assistant'; content: string }
  | { type: 'function_call'; call_id: string; name: string; arguments: string }
  | { type: 'function_call_output'; call_id: string; output: string };

/** Traduce el historial estilo Chat Completions al formato de entrada de la Responses API. */
export function toResponsesInput(messages: ChatMessage[]): { instructions: string; input: ResponsesInputItem[] } {
  const instructions: string[] = [];
  const input: ResponsesInputItem[] = [];
  for (const m of messages) {
    if (m.role === 'system') {
      if (m.content) instructions.push(m.content);
    } else if (m.role === 'tool') {
      input.push({ type: 'function_call_output', call_id: m.tool_call_id ?? '', output: m.content ?? '' });
    } else {
      if (m.content) input.push({ role: m.role, content: m.content });
      for (const tc of m.tool_calls ?? []) {
        input.push({ type: 'function_call', call_id: tc.id, name: tc.function.name, arguments: tc.function.arguments });
      }
    }
  }
  return { instructions: instructions.join('\n\n'), input };
}

export class OpenAiProvider implements LlmProvider {
  name = 'openai';
  private client = new OpenAI({ apiKey: env.openaiKey });

  async *chat(messages: ChatMessage[], tools: ToolSpec[], signal?: AbortSignal): AsyncIterable<LlmEvent> {
    if (usesResponsesApi(env.chatModel)) {
      yield* this.chatResponses(messages, tools, signal);
      return;
    }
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

  /** Misma semántica de eventos que Chat Completions, sobre /v1/responses (modelos GPT-6+). */
  private async *chatResponses(messages: ChatMessage[], tools: ToolSpec[], signal?: AbortSignal): AsyncIterable<LlmEvent> {
    const { instructions, input } = toResponsesInput(messages);
    const stream = await this.client.responses.create(
      {
        model: env.chatModel,
        instructions,
        input: input as never,
        stream: true,
        store: false,
        max_output_tokens: 4000,
        reasoning: { effort: 'low' },
        ...(tools.length
          ? { tools: tools.map((t) => ({ type: 'function' as const, name: t.name, description: t.description, parameters: t.parameters, strict: false })), tool_choice: 'auto' as const }
          : {}),
      } as never,
      { signal },
    );
    const calls: Array<{ id: string; name: string; arguments: string }> = [];
    let incomplete = false;
    for await (const ev of stream as unknown as AsyncIterable<Record<string, any>>) {
      if (ev.type === 'response.output_text.delta' && ev.delta) yield { type: 'token', text: ev.delta };
      else if (ev.type === 'response.output_item.done' && ev.item?.type === 'function_call') {
        calls.push({ id: ev.item.call_id, name: ev.item.name, arguments: ev.item.arguments ?? '' });
      } else if (ev.type === 'response.completed' || ev.type === 'response.incomplete') {
        if (ev.type === 'response.incomplete') incomplete = true;
        const total = ev.response?.usage?.total_tokens;
        if (typeof total === 'number') yield { type: 'usage', tokens: total };
      } else if (ev.type === 'response.failed' || ev.type === 'error') {
        throw new Error(ev.response?.error?.message ?? ev.message ?? 'responses_stream_error');
      }
    }
    // Igual que en Chat Completions: no se ejecutan argumentos truncados; máximo 5 tools por iteración
    if (calls.length && !incomplete) yield { type: 'tool_calls', calls: calls.slice(0, 5) };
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
