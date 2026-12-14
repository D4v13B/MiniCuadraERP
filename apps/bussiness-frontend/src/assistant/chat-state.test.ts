import { describe, expect, it } from 'vitest';
import { parseSse } from '../lib/sse';
import { applyChatEvent, newAssistantMessage, type ChatMessage } from './chat-state';

function run(stream: string): { msg: ChatMessage; conversationId?: string } {
  let msg = newAssistantMessage('a1');
  let conversationId: string | undefined;
  for (const ev of parseSse(stream)) {
    const r = applyChatEvent(msg, ev);
    msg = r.msg;
    conversationId = r.conversationId ?? conversationId;
  }
  return { msg, conversationId };
}

const ev = (event: string, data: unknown) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;

describe('applyChatEvent', () => {
  it('acumula tokens, citas y conversationId, y termina con done', () => {
    const { msg, conversationId } = run(
      ev('conversation', { conversationId: 'c-1' }) +
        ev('citation', { n: 1, source: 'contador/cierre.md', title: 'Cierre', heading: 'Cerrar un periodo', score: 0.81, excerpt: 'Vaya a Contabilidad…' }) +
        ev('citation', { n: 1, source: 'dup', title: 'dup', heading: '', score: 0, excerpt: '' }) +
        ev('token', { text: 'Según ' }) +
        ev('token', { text: '[1].' }) +
        ev('done', { conversationId: 'c-1' }),
    );
    expect(conversationId).toBe('c-1');
    expect(msg.text).toBe('Según [1].');
    expect(msg.citations).toHaveLength(1);
    expect(msg.citations[0].source).toBe('contador/cierre.md');
    expect(msg.streaming).toBe(false);
  });

  it('marca el chip de la tool como consultando y luego con su resultado', () => {
    let msg = newAssistantMessage('a');
    msg = applyChatEvent(msg, { event: 'tool_call', data: JSON.stringify({ tool: 'get_stock', args: { q: 'laptop' } }) }).msg;
    expect(msg.tools).toEqual([{ tool: 'get_stock', args: { q: 'laptop' }, status: 'running' }]);
    msg = applyChatEvent(msg, { event: 'tool_result', data: JSON.stringify({ tool: 'get_stock', ok: false, preview: '{"status":403}' }) }).msg;
    expect(msg.tools[0]).toMatchObject({ status: 'error', preview: '{"status":403}' });
  });

  it('registra acciones propuestas como pendientes', () => {
    const { msg } = run(ev('tool_proposed', { id: 'tc-9', tool: 'create_third_party', args: { name: 'Ferretería Istmo', kind: 'customer' } }) + ev('done', {}));
    expect(msg.proposals).toEqual([{ id: 'tc-9', tool: 'create_third_party', args: { name: 'Ferretería Istmo', kind: 'customer' }, status: 'pending' }]);
  });

  it('un evento error detiene el streaming con el detalle', () => {
    const { msg } = run(ev('token', { text: 'Hola' }) + ev('error', { code: 'ai_error', detail: 'No fue posible completar la respuesta' }));
    expect(msg.streaming).toBe(false);
    expect(msg.error).toEqual({ code: 'ai_error', detail: 'No fue posible completar la respuesta' });
  });

  it('ignora eventos desconocidos y datos no JSON sin romperse', () => {
    const base = newAssistantMessage('x');
    expect(applyChatEvent(base, { event: 'ping', data: 'x' }).msg).toBe(base);
    expect(applyChatEvent(base, { event: 'token', data: 'no-json' }).msg.text).toBe('');
  });
});
