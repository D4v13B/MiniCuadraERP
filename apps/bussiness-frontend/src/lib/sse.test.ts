import { describe, expect, it } from 'vitest';
import { SseParser, parseSse, readSseStream, type SseEvent } from './sse';

const STREAM =
  'event: conversation\ndata: {"conversationId":"c1"}\n\n' +
  'event: token\ndata: {"text":"Hola "}\n\n' +
  'event: token\ndata: {"text":"mundo"}\n\n' +
  'event: tool_proposed\ndata: {"id":"t1","tool":"create_third_party","args":{"name":"Ferretería Istmo"}}\n\n' +
  'event: done\ndata: {}\n\n';

describe('SseParser', () => {
  it('convierte un stream completo en eventos', () => {
    const evs = parseSse(STREAM);
    expect(evs.map((e) => e.event)).toEqual(['conversation', 'token', 'token', 'tool_proposed', 'done']);
    expect(JSON.parse(evs[3].data).args.name).toBe('Ferretería Istmo');
  });

  it('reensambla eventos partidos en cualquier punto entre chunks', () => {
    const expected = parseSse(STREAM);
    // Todos los puntos de corte posibles (incluido a mitad de "event:", de "data:" y del \n\n)
    for (let cut = 1; cut < STREAM.length; cut++) {
      const p = new SseParser();
      const got = [...p.feed(STREAM.slice(0, cut)), ...p.feed(STREAM.slice(cut)), ...p.flush()];
      expect(got).toEqual(expected);
    }
  });

  it('soporta chunks de un carácter', () => {
    const p = new SseParser();
    const got: SseEvent[] = [];
    for (const ch of STREAM) got.push(...p.feed(ch));
    got.push(...p.flush());
    expect(got).toEqual(parseSse(STREAM));
  });

  it('no emite un evento hasta recibir la línea en blanco', () => {
    const p = new SseParser();
    expect(p.feed('event: token\ndata: {"text":"a"}\n')).toEqual([]);
    expect(p.feed('\n')).toEqual([{ event: 'token', data: '{"text":"a"}' }]);
  });

  it('acepta finales de línea CRLF y CR, incluso con \\r\\n partido entre chunks', () => {
    const p = new SseParser();
    const a = p.feed('event: token\r');
    const b = p.feed('\ndata: x\r\n\r\nevent: done\rdata: y\r\r');
    // El \r final se retiene (podría ser la mitad de un \r\n); flush lo resuelve.
    expect(b).toEqual([{ event: 'token', data: 'x' }]);
    expect([...a, ...b, ...p.flush()]).toEqual([
      { event: 'token', data: 'x' },
      { event: 'done', data: 'y' },
    ]);
  });

  it('une varias líneas data con \\n, ignora comentarios y usa "message" por defecto', () => {
    expect(parseSse(': keep-alive\n\ndata: uno\ndata: dos\n\n')).toEqual([{ event: 'message', data: 'uno\ndos' }]);
  });

  it('quita solo el primer espacio después de ":" y conserva el resto', () => {
    expect(parseSse('event:token\ndata:  dos espacios\n\n')).toEqual([{ event: 'token', data: ' dos espacios' }]);
  });

  it('flush despacha el último evento si el stream termina sin línea en blanco', () => {
    const p = new SseParser();
    expect(p.feed('event: done\ndata: {}')).toEqual([]);
    expect(p.flush()).toEqual([{ event: 'done', data: '{}' }]);
  });
});

describe('readSseStream', () => {
  it('lee un ReadableStream de bytes con caracteres multibyte partidos', async () => {
    const bytes = new TextEncoder().encode('event: token\ndata: {"text":"Ñandú ✓"}\n\nevent: done\ndata: {}\n\n');
    // Corta en medio de la "Ñ" (2 bytes) y del "✓" (3 bytes)
    const idxN = bytes.indexOf(0xc3);
    const chunks = [bytes.slice(0, idxN + 1), bytes.slice(idxN + 1, bytes.length - 20), bytes.slice(bytes.length - 20)];
    const stream = new ReadableStream<Uint8Array>({
      start(c) {
        chunks.forEach((ch) => c.enqueue(ch));
        c.close();
      },
    });
    const got: SseEvent[] = [];
    await readSseStream(stream, (e) => got.push(e));
    expect(got.map((e) => e.event)).toEqual(['token', 'done']);
    expect(JSON.parse(got[0].data).text).toBe('Ñandú ✓');
  });
});
