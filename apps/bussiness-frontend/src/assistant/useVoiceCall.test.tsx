import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useVoiceCall } from './useVoiceCall';

function wrapper({ children }: { children: ReactNode }) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

/** Dobles mínimos de WebRTC: jsdom no implementa RTCPeerConnection ni getUserMedia. */
class FakeTrack {
  enabled = true;
  stopped = false;
  stop() {
    this.stopped = true;
  }
}
class FakeDataChannel {
  readyState = 'connecting';
  sent: string[] = [];
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onmessage: ((m: { data: string }) => void) | null = null;
  send(s: string) {
    this.sent.push(s);
  }
  close() {
    this.readyState = 'closed';
  }
  open() {
    this.readyState = 'open';
    this.onopen?.();
  }
  emit(ev: unknown) {
    this.onmessage?.({ data: JSON.stringify(ev) });
  }
}
class FakePeerConnection {
  static last: FakePeerConnection;
  dc = new FakeDataChannel();
  remote?: RTCSessionDescriptionInit;
  closed = false;
  senders: { track: FakeTrack }[] = [];
  connectionState = 'new';
  ontrack: unknown = null;
  onconnectionstatechange: unknown = null;
  constructor() {
    FakePeerConnection.last = this;
  }
  addTrack(track: FakeTrack) {
    this.senders.push({ track });
  }
  getSenders() {
    return this.senders;
  }
  createDataChannel() {
    return this.dc;
  }
  async createOffer() {
    return { type: 'offer', sdp: 'v=0 offer-sdp' };
  }
  async setLocalDescription() {}
  async setRemoteDescription(d: RTCSessionDescriptionInit) {
    this.remote = d;
  }
  close() {
    this.closed = true;
  }
}

const session = {
  sessionId: 'sess_1',
  conversationId: '00000000-0000-4000-8000-000000000001',
  sdp: 'v=0 answer-sdp',
  provider: 'live',
  model: 'gpt-live-1.1',
  delegateModel: 'gpt-6.3-astra',
  tools: ['get_stock', 'create_sales_order'],
  expiresAt: '2026-12-14T16:10:00.000Z',
};

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

describe('useVoiceCall', () => {
  let track: FakeTrack;
  beforeEach(() => {
    localStorage.setItem('cuadra.accessToken', 'jwt-test');
    localStorage.setItem('cuadra.companyId', 'company-a');
    track = new FakeTrack();
    const stream = { getAudioTracks: () => [track], getTracks: () => [track] };
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: vi.fn(async () => stream) } });
    vi.stubGlobal('RTCPeerConnection', FakePeerConnection);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it('crea la sesión con JWT y X-Company-Id, reenvía tool calls y guarda la transcripción al colgar', async () => {
    const calls: { url: string; headers: Headers; body: Record<string, unknown> }[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      const body = JSON.parse(String(init?.body ?? '{}'));
      calls.push({ url: String(url), headers: new Headers(init?.headers), body });
      if (String(url).endsWith('/voice/session')) return json(session, 201);
      if (String(url).endsWith('/voice/tool-call'))
        return body.name === 'get_stock'
          ? json({ status: 'ok', output: '{"qty":4}' })
          : json({ status: 'pending_confirmation', toolCallId: 'tc-9', tool: 'create_sales_order', args: { customerId: 'c-1' } });
      if (String(url).endsWith('/voice/transcript')) return new Response(null, { status: 204 });
      return json({});
    });
    const onProposal = vi.fn();
    const { result } = renderHook(() => useVoiceCall({ onProposal }), { wrapper });

    await act(() => result.current.start());
    const pc = FakePeerConnection.last;
    expect(calls[0].url).toBe('/api/ai/voice/session');
    expect(calls[0].headers.get('Authorization')).toBe('Bearer jwt-test');
    expect(calls[0].headers.get('X-Company-Id')).toBe('company-a');
    expect(calls[0].body).toEqual({ sdp: 'v=0 offer-sdp' });
    expect(pc.remote).toEqual({ type: 'answer', sdp: 'v=0 answer-sdp' });
    expect(result.current.status).toBe('connecting');

    act(() => pc.dc.open());
    expect(result.current.status).toBe('live');

    act(() => {
      pc.dc.emit({ type: 'session.input_transcript.delta', delta: '¿Cuántas laptops ' });
      pc.dc.emit({ type: 'session.input_transcript.delta', delta: 'hay?' });
      pc.dc.emit({ type: 'session.output_transcript.delta', delta: 'Hay cuatro.' });
    });
    expect(result.current.turns.map((t) => [t.role, t.text])).toEqual([
      ['user', '¿Cuántas laptops hay?'],
      ['assistant', 'Hay cuatro.'],
    ]);

    // Lectura → function_call_output con el resultado + response.create
    act(() => pc.dc.emit({ type: 'response.event', event: { type: 'response.output_item.done', item: { type: 'function_call', call_id: 'call_a', name: 'get_stock', arguments: '{"q":"laptop"}' } } }));
    await waitFor(() => expect(pc.dc.sent).toHaveLength(2));
    expect(JSON.parse(pc.dc.sent[0])).toEqual({ type: 'response.item.create', item: { type: 'function_call_output', call_id: 'call_a', output: '{"status":"ok","output":"{\\"qty\\":4}"}' } });
    expect(JSON.parse(pc.dc.sent[1])).toEqual({ type: 'response.create' });
    const toolReq = calls.find((c) => c.url.endsWith('/voice/tool-call'))!;
    expect(toolReq.body).toEqual({ sessionId: 'sess_1', conversationId: session.conversationId, callId: 'call_a', name: 'get_stock', arguments: '{"q":"laptop"}' });

    // Escritura → tarjeta de confirmación; al modelo solo va {status, toolCallId}
    act(() => pc.dc.emit({ type: 'response.event', event: { type: 'response.output_item.done', item: { type: 'function_call', call_id: 'call_b', name: 'create_sales_order', arguments: '{}' } } }));
    await waitFor(() => expect(pc.dc.sent).toHaveLength(4));
    expect(onProposal).toHaveBeenCalledWith({ id: 'tc-9', tool: 'create_sales_order', args: { customerId: 'c-1' }, status: 'pending' });
    expect(JSON.parse(JSON.parse(pc.dc.sent[2]).item.output)).toEqual({ status: 'pending_confirmation', toolCallId: 'tc-9' });
    expect(result.current.tools.map((t) => t.status)).toEqual(['ok', 'pending']);

    // Una repetición del mismo call_id no se ejecuta dos veces
    act(() => pc.dc.emit({ type: 'response.event', event: { type: 'response.output_item.done', item: { type: 'function_call', call_id: 'call_a', name: 'get_stock', arguments: '{}' } } }));
    expect(calls.filter((c) => c.url.endsWith('/voice/tool-call'))).toHaveLength(2);

    act(() => result.current.toggleMute());
    expect(track.enabled).toBe(false);

    act(() => result.current.hangUp());
    expect(result.current.status).toBe('ended');
    expect(track.stopped).toBe(true);
    expect(pc.closed).toBe(true);
    await waitFor(() => expect(result.current.transcriptSave).toBe('saved'));
    const tr = calls.find((c) => c.url.endsWith('/voice/transcript'))!;
    expect(tr.body).toMatchObject({ sessionId: 'sess_1', conversationId: session.conversationId });
    expect((tr.body.turns as { role: string; text: string }[]).map((t) => t.text)).toEqual(['¿Cuántas laptops hay?', 'Hay cuatro.']);
  });

  it('cuelga solo al llegar a la duración máxima', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'setInterval', 'Date'] });
    try {
      vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => (String(url).endsWith('/voice/session') ? json({ ...session, voiceMaxSeconds: 5 }, 201) : new Response(null, { status: 204 })));
      const { result } = renderHook(() => useVoiceCall({ onProposal: vi.fn() }), { wrapper });
      await act(() => result.current.start());
      act(() => FakePeerConnection.last.dc.open());
      act(() => vi.advanceTimersByTime(4_000));
      expect(result.current.status).toBe('live');
      act(() => vi.advanceTimersByTime(1_100));
      expect(result.current.status).toBe('ended');
      expect(result.current.endReason).toBe('timeout');
      expect(track.stopped).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('muestra el detalle de la API si la sesión es rechazada y libera el micrófono', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      json({ status: 429, code: 'rate_limited', detail: 'Se alcanzó el límite diario de IA del tenant' }, 429),
    );
    const { result } = renderHook(() => useVoiceCall({ onProposal: vi.fn() }), { wrapper });
    await act(() => result.current.start());
    expect(result.current.status).toBe('error');
    expect(result.current.error).toBe('Se alcanzó el límite diario de IA del tenant');
    expect(track.stopped).toBe(true);
  });

  it('explica cuando se niega el permiso del micrófono', async () => {
    (navigator.mediaDevices.getUserMedia as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new DOMException('denied', 'NotAllowedError'));
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const { result } = renderHook(() => useVoiceCall({ onProposal: vi.fn() }), { wrapper });
    await act(() => result.current.start());
    expect(result.current.status).toBe('error');
    expect(result.current.error).toMatch(/micrófono/);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
