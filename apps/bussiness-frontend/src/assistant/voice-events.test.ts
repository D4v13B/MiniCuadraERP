import { describe, expect, it } from 'vitest';
import {
  appendTranscript,
  dispatchVoiceEvent,
  formatDuration,
  isVoiceEnabled,
  toolOutputForModel,
  toolResultEvents,
  transcriptBatches,
  type VoiceTurn,
} from './voice-events';

const fnCall = { type: 'function_call', call_id: 'call_1', name: 'get_sales_forecast', arguments: '{"horizon":30}' };

describe('dispatchVoiceEvent', () => {
  it('extrae la llamada a función del envelope response.event (GPT-Live)', () => {
    const raw = JSON.stringify({ type: 'response.event', event: { type: 'response.output_item.done', item: fnCall } });
    expect(dispatchVoiceEvent(raw)).toEqual({ kind: 'function_call', callId: 'call_1', name: 'get_sales_forecast', arguments: '{"horizon":30}' });
  });

  it('acepta response.output_item.done sin envelope (Plan B realtime)', () => {
    expect(dispatchVoiceEvent({ type: 'response.output_item.done', item: fnCall })).toMatchObject({ kind: 'function_call', callId: 'call_1' });
  });

  it('ignora items que no son function_call o vienen incompletos', () => {
    expect(dispatchVoiceEvent({ type: 'response.event', event: { type: 'response.output_item.done', item: { type: 'message', content: [] } } })).toEqual({ kind: 'ignore' });
    expect(dispatchVoiceEvent({ type: 'response.event', event: { type: 'response.output_item.done', item: { type: 'function_call', name: 'x' } } })).toEqual({ kind: 'ignore' });
    expect(dispatchVoiceEvent({ type: 'response.event', event: { type: 'response.output_item.added', item: fnCall } })).toEqual({ kind: 'ignore' });
  });

  it('serializa argumentos que llegan como objeto y usa {} si faltan', () => {
    const a = dispatchVoiceEvent({ type: 'response.output_item.done', item: { type: 'function_call', call_id: 'c', name: 'get_stock', arguments: { q: 'laptop' } } });
    expect(a).toMatchObject({ arguments: '{"q":"laptop"}' });
    const b = dispatchVoiceEvent({ type: 'response.output_item.done', item: { type: 'function_call', call_id: 'c', name: 'get_stock' } });
    expect(b).toMatchObject({ arguments: '{}' });
  });

  it('distingue la transcripción del usuario y la del asistente', () => {
    expect(dispatchVoiceEvent('{"type":"session.input_transcript.delta","delta":"¿cuánto "}')).toEqual({ kind: 'transcript', role: 'user', delta: '¿cuánto ' });
    expect(dispatchVoiceEvent('{"type":"session.output_transcript.delta","delta":"Unos doce"}')).toEqual({ kind: 'transcript', role: 'assistant', delta: 'Unos doce' });
    expect(dispatchVoiceEvent({ type: 'response.output_audio_transcript.delta', delta: 'x' })).toMatchObject({ role: 'assistant' });
    expect(dispatchVoiceEvent({ type: 'session.input_transcript.delta', delta: '' })).toEqual({ kind: 'ignore' });
  });

  it('ignora JSON inválido, tipos desconocidos y valores no objeto sin lanzar', () => {
    expect(dispatchVoiceEvent('{no json')).toEqual({ kind: 'ignore' });
    expect(dispatchVoiceEvent('[1,2]')).toEqual({ kind: 'ignore' });
    expect(dispatchVoiceEvent(null)).toEqual({ kind: 'ignore' });
    expect(dispatchVoiceEvent({ type: 'session.created' })).toEqual({ kind: 'ignore' });
  });
});

describe('appendTranscript', () => {
  const t0 = new Date('2026-12-14T15:00:00.000Z');
  const t1 = new Date('2026-12-14T15:00:05.000Z');

  it('concatena fragmentos del mismo hablante y abre turno al cambiar', () => {
    let turns: VoiceTurn[] = [];
    turns = appendTranscript(turns, 'user', '¿Cuánto voy ', t0);
    turns = appendTranscript(turns, 'user', 'a vender?', t1);
    turns = appendTranscript(turns, 'assistant', 'Unos doce mil', t1);
    turns = appendTranscript(turns, 'user', 'Gracias', t1);
    expect(turns.map((t) => [t.role, t.text])).toEqual([
      ['user', '¿Cuánto voy a vender?'],
      ['assistant', 'Unos doce mil'],
      ['user', 'Gracias'],
    ]);
    expect(turns[0].at).toBe(t0.toISOString());
    expect(new Set(turns.map((t) => t.id)).size).toBe(3);
  });

  it('no cambia nada con un fragmento vacío', () => {
    const turns = appendTranscript([], 'user', 'hola', t0);
    expect(appendTranscript(turns, 'assistant', '', t1)).toBe(turns);
  });
});

describe('transcriptBatches', () => {
  it('recorta, descarta vacíos, limita el texto y parte en lotes de 50', () => {
    const turns: VoiceTurn[] = Array.from({ length: 52 }, (_, i) => ({ id: `t${i}`, role: i % 2 ? 'assistant' : 'user', text: `  turno ${i} `, at: '2026-12-14T15:00:00.000Z' }));
    turns.push({ id: 'vacío', role: 'user', text: '   ', at: '2026-12-14T15:00:00.000Z' });
    turns.push({ id: 'largo', role: 'assistant', text: 'x'.repeat(5000), at: '2026-12-14T15:00:00.000Z' });
    const batches = transcriptBatches(turns);
    expect(batches.map((b) => b.length)).toEqual([50, 3]);
    expect(batches[0][0]).toEqual({ role: 'user', text: 'turno 0', at: '2026-12-14T15:00:00.000Z' });
    expect(batches[1][2].text).toHaveLength(4000);
    expect(transcriptBatches([])).toEqual([]);
  });
});

describe('toolOutputForModel / toolResultEvents', () => {
  it('en pending_confirmation solo reenvía status y toolCallId (AC-AI-008)', () => {
    const out = toolOutputForModel({ status: 'pending_confirmation', toolCallId: 'tc-1', tool: 'create_sales_order', args: { customerId: 'x' } });
    expect(JSON.parse(out)).toEqual({ status: 'pending_confirmation', toolCallId: 'tc-1' });
  });

  it('reenvía lecturas y errores tal como los devuelve el orquestador', () => {
    expect(JSON.parse(toolOutputForModel({ status: 'ok', output: '{"total":10}' }))).toEqual({ status: 'ok', output: '{"total":10}' });
    expect(JSON.parse(toolOutputForModel({ status: 'error', code: 'tool_not_allowed', detail: 'No permitido' }))).toEqual({ status: 'error', code: 'tool_not_allowed', detail: 'No permitido' });
  });

  it('GPT-Live usa response.item.create + response.create; realtime usa conversation.item.create', () => {
    expect(toolResultEvents('live', 'call_1', '{}')).toEqual([
      { type: 'response.item.create', item: { type: 'function_call_output', call_id: 'call_1', output: '{}' } },
      { type: 'response.create' },
    ]);
    expect(toolResultEvents('realtime', 'call_1', '{}')[0]).toMatchObject({ type: 'conversation.item.create' });
  });
});

describe('isVoiceEnabled / formatDuration', () => {
  it('sin definir u otro valor → oculto; true/1 → visible', () => {
    expect(isVoiceEnabled(undefined)).toBe(false);
    expect(isVoiceEnabled('')).toBe(false);
    expect(isVoiceEnabled('false')).toBe(false);
    expect(isVoiceEnabled('true')).toBe(true);
    expect(isVoiceEnabled(' TRUE ')).toBe(true);
    expect(isVoiceEnabled('1')).toBe(true);
  });

  it('formatea mm:ss', () => {
    expect(formatDuration(0)).toBe('00:00');
    expect(formatDuration(65.9)).toBe('01:05');
    expect(formatDuration(600)).toBe('10:00');
    expect(formatDuration(-3)).toBe('00:00');
  });
});
