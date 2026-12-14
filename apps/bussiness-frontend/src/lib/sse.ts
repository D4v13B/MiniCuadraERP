export interface SseEvent {
  event: string;
  data: string;
  id?: string;
}

/**
 * Parser incremental de text/event-stream (WHATWG). Acepta chunks arbitrarios:
 * los eventos o líneas partidos entre chunks se acumulan hasta la línea en blanco.
 */
export class SseParser {
  private buffer = '';
  private event = '';
  private data: string[] = [];
  private id: string | undefined;

  /** Alimenta un chunk de texto y devuelve los eventos completos encontrados. */
  feed(chunk: string): SseEvent[] {
    this.buffer += chunk;
    const out: SseEvent[] = [];
    // Separa por \r\n, \n o \r. Un \r final podría ser la mitad de un \r\n: se espera al siguiente chunk.
    let match: RegExpExecArray | null;
    const re = /\r\n|\n|\r(?!$)/g;
    let start = 0;
    while ((match = re.exec(this.buffer))) {
      const line = this.buffer.slice(start, match.index);
      start = match.index + match[0].length;
      const ev = this.processLine(line);
      if (ev) out.push(ev);
    }
    this.buffer = this.buffer.slice(start);
    return out;
  }

  /** Fin del stream: despacha un evento pendiente sin línea en blanco final. */
  flush(): SseEvent[] {
    const out: SseEvent[] = [];
    if (this.buffer) {
      const ev = this.processLine(this.buffer.replace(/\r$/, ''));
      this.buffer = '';
      if (ev) out.push(ev);
    }
    const last = this.dispatch();
    if (last) out.push(last);
    return out;
  }

  private processLine(line: string): SseEvent | null {
    if (line === '') return this.dispatch();
    if (line.startsWith(':')) return null; // comentario / keep-alive
    const idx = line.indexOf(':');
    const field = idx === -1 ? line : line.slice(0, idx);
    let value = idx === -1 ? '' : line.slice(idx + 1);
    if (value.startsWith(' ')) value = value.slice(1);
    if (field === 'event') this.event = value;
    else if (field === 'data') this.data.push(value);
    else if (field === 'id') this.id = value;
    return null;
  }

  private dispatch(): SseEvent | null {
    if (!this.data.length && !this.event) return null;
    const ev: SseEvent = { event: this.event || 'message', data: this.data.join('\n') };
    if (this.id !== undefined) ev.id = this.id;
    this.event = '';
    this.data = [];
    return ev;
  }
}

/** Conveniencia: parsea un texto completo. */
export function parseSse(text: string): SseEvent[] {
  const p = new SseParser();
  return [...p.feed(text), ...p.flush()];
}

/** Lee un ReadableStream de bytes y emite eventos SSE conforme llegan. */
export async function readSseStream(body: ReadableStream<Uint8Array>, onEvent: (ev: SseEvent) => void, signal?: AbortSignal): Promise<void> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  const parser = new SseParser();
  try {
    for (;;) {
      if (signal?.aborted) break;
      const { done, value } = await reader.read();
      if (done) break;
      for (const ev of parser.feed(decoder.decode(value, { stream: true }))) onEvent(ev);
    }
    for (const ev of parser.feed(decoder.decode())) onEvent(ev);
    for (const ev of parser.flush()) onEvent(ev);
  } finally {
    reader.releaseLock();
  }
}
