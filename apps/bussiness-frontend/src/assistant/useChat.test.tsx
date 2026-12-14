import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useChat } from './useChat';

function wrapper({ children }: { children: ReactNode }) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

function sseResponse(chunks: string[]): Response {
  const enc = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      chunks.forEach((ch) => c.enqueue(enc.encode(ch)));
      c.close();
    },
  });
  return new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
}

describe('useChat', () => {
  beforeEach(() => {
    localStorage.setItem('cuadra.accessToken', 'jwt-test');
    localStorage.setItem('cuadra.companyId', 'company-a');
  });
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('envía JWT y X-Company-Id, y arma la respuesta desde chunks partidos', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
      if (String(url).endsWith('/chat'))
        return sseResponse(['event: conversation\ndata: {"conversationId":"c1"}\n\nevent: tok', 'en\ndata: {"text":"Hola "}\n', '\nevent: token\ndata: {"text":"Ana"}\n\nevent: done\ndata: {}\n\n']);
      return new Response('{}', { status: 200 });
    });
    const { result } = renderHook(() => useChat(), { wrapper });
    await act(() => result.current.send('hola'));

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/ai/chat');
    const headers = new Headers(init?.headers);
    expect(headers.get('Authorization')).toBe('Bearer jwt-test');
    expect(headers.get('X-Company-Id')).toBe('company-a');
    expect(JSON.parse(String(init?.body))).toEqual({ message: 'hola' });

    const [user, assistant] = result.current.messages;
    expect(user).toMatchObject({ role: 'user', text: 'hola' });
    expect(assistant).toMatchObject({ role: 'assistant', text: 'Hola Ana', streaming: false });

    // El siguiente mensaje continúa la misma conversación
    await act(() => result.current.send('otra'));
    expect(JSON.parse(String(fetchMock.mock.calls.at(-1)?.[1]?.body))).toEqual({ message: 'otra', conversationId: 'c1' });
  });

  it('un 429 muestra el límite y no deja un mensaje del asistente vacío', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ status: 429, code: 'rate_limited', detail: 'Máximo 20 mensajes por minuto' }), { status: 429, headers: { 'Content-Type': 'application/problem+json' } }),
    );
    const { result } = renderHook(() => useChat(), { wrapper });
    await act(() => result.current.send('hola'));
    expect(result.current.limit).toEqual({ detail: 'Máximo 20 mensajes por minuto' });
    expect(result.current.messages.map((m) => m.role)).toEqual(['user']);
    expect(result.current.busy).toBe(false);
  });

  it('confirmar una acción propuesta llama a approve y guarda el resultado', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
      if (String(url).endsWith('/chat')) return sseResponse(['event: tool_proposed\ndata: {"id":"tc1","tool":"create_third_party","args":{"name":"Ferretería Istmo"}}\n\nevent: done\ndata: {}\n\n']);
      return new Response(JSON.stringify({ id: 'tc1', tool: 'create_third_party', status: 'executed', result: { id: 'tp1', name: 'Ferretería Istmo' } }), { status: 200 });
    });
    const { result } = renderHook(() => useChat(), { wrapper });
    await act(() => result.current.send('crea el cliente ferretería istmo'));
    expect(result.current.messages[1].proposals[0].status).toBe('pending');

    await act(() => result.current.decide('tc1', 'create_third_party', true));
    expect(fetchMock.mock.calls.at(-1)?.[0]).toBe('/api/ai/tool-calls/tc1/approve');
    await waitFor(() => expect(result.current.messages[1].proposals[0]).toMatchObject({ status: 'executed', result: { name: 'Ferretería Istmo' } }));
  });

  it('si la aprobación falla, la tarjeta vuelve a pendiente con el detalle del error', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
      if (String(url).endsWith('/chat')) return sseResponse(['event: tool_proposed\ndata: {"id":"tc2","tool":"invoice_sales_order","args":{}}\n\n']);
      return new Response(JSON.stringify({ status: 409, code: 'invalid_state', detail: 'La acción ya fue procesada (executed)' }), { status: 409 });
    });
    const { result } = renderHook(() => useChat(), { wrapper });
    await act(() => result.current.send('factura'));
    await act(() => result.current.decide('tc2', 'invoice_sales_order', true));
    expect(result.current.messages[1].proposals[0]).toMatchObject({ status: 'pending', error: 'La acción ya fue procesada (executed)' });
  });
});
