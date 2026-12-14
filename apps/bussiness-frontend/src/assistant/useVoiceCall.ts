import { useCallback, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ApiError, aiApi, errorMessage } from '../lib/api';
import type { Proposal } from './chat-state';
import {
  DEFAULT_VOICE_MAX_SECONDS,
  appendTranscript,
  dispatchVoiceEvent,
  toolOutputForModel,
  toolResultEvents,
  transcriptBatches,
  type VoiceProviderName,
  type VoiceToolCallResult,
  type VoiceTurn,
} from './voice-events';

/** Respuesta de POST /api/ai/voice/session (SPEC-03). Nunca trae la API key (BR-AI-007). */
export interface VoiceSessionResponse {
  sessionId: string;
  conversationId: string;
  sdp: string;
  provider: VoiceProviderName;
  model: string;
  delegateModel: string;
  tools: string[];
  expiresAt: string;
  /** Opcional: si el orquestador lo informa, reemplaza los 600 s por defecto. */
  voiceMaxSeconds?: number;
}

export type VoiceCallStatus = 'idle' | 'connecting' | 'live' | 'ended' | 'error';
export type VoiceEndReason = 'user' | 'timeout' | 'unmount';
export type TranscriptSave = 'idle' | 'saving' | 'saved' | 'error';

export interface VoiceToolActivity {
  callId: string;
  name: string;
  status: 'running' | 'ok' | 'pending' | 'error';
}

export interface AudioLevels {
  /** Micrófono del usuario, 0..1. */
  input: number;
  /** Voz del asistente, 0..1. */
  output: number;
}

interface LiveSession {
  sessionId: string;
  conversationId: string;
  provider: VoiceProviderName;
}

function micErrorMessage(e: unknown): string {
  const name = e instanceof DOMException ? e.name : '';
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'Permita el acceso al micrófono para iniciar la llamada.';
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'No se encontró un micrófono disponible.';
  if (name === 'NotReadableError') return 'El micrófono está en uso por otra aplicación.';
  return errorMessage(e);
}

function rms(analyser: AnalyserNode | null, buf: Uint8Array<ArrayBuffer> | null): number {
  if (!analyser || !buf) return 0;
  analyser.getByteTimeDomainData(buf);
  let sum = 0;
  for (let i = 0; i < buf.length; i++) {
    const v = (buf[i] - 128) / 128;
    sum += v * v;
  }
  // La voz rara vez pasa de ~0.3 RMS: se amplifica para que el orbe se mueva de forma visible.
  return Math.min(1, Math.sqrt(sum / buf.length) * 3);
}

function safeArgs(text: string): Record<string, unknown> {
  try {
    const v = JSON.parse(text);
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/**
 * Llamada de voz con GPT-Live por WebRTC (SPEC-08). El orquestador crea la sesión (la API key no llega al navegador),
 * ejecuta las tools con la política del chat y guarda la transcripción. Este hook solo transporta eventos.
 */
export function useVoiceCall({ onProposal }: { onProposal: (p: Proposal) => void }) {
  const qc = useQueryClient();
  const [status, setStatusState] = useState<VoiceCallStatus>('idle');
  const [error, setError] = useState<string | null>(null);
  const [turns, setTurns] = useState<VoiceTurn[]>([]);
  const [tools, setTools] = useState<VoiceToolActivity[]>([]);
  const [muted, setMuted] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [maxSeconds, setMaxSeconds] = useState(DEFAULT_VOICE_MAX_SECONDS);
  const [endReason, setEndReason] = useState<VoiceEndReason | null>(null);
  const [transcriptSave, setTranscriptSave] = useState<TranscriptSave>('idle');

  const statusRef = useRef<VoiceCallStatus>('idle');
  const genRef = useRef(0);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const dcRef = useRef<RTCDataChannel | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const inputAnalyser = useRef<{ node: AnalyserNode; buf: Uint8Array<ArrayBuffer> } | null>(null);
  const outputAnalyser = useRef<{ node: AnalyserNode; buf: Uint8Array<ArrayBuffer> } | null>(null);
  const sessionRef = useRef<LiveSession | null>(null);
  const turnsRef = useRef<VoiceTurn[]>([]);
  const handledCalls = useRef(new Set<string>());
  const timers = useRef<{ tick?: ReturnType<typeof setInterval>; deadline?: ReturnType<typeof setTimeout> }>({});
  const onProposalRef = useRef(onProposal);
  onProposalRef.current = onProposal;

  const setStatus = useCallback((s: VoiceCallStatus) => {
    statusRef.current = s;
    setStatusState(s);
  }, []);

  /** Libera micrófono, conexión, audio y temporizadores. Idempotente. */
  const teardown = useCallback(() => {
    clearInterval(timers.current.tick);
    clearTimeout(timers.current.deadline);
    timers.current = {};
    const dc = dcRef.current;
    if (dc) {
      dc.onmessage = dc.onopen = dc.onclose = null;
      try {
        dc.close();
      } catch {
        /* ya cerrado */
      }
    }
    const pc = pcRef.current;
    if (pc) {
      pc.ontrack = pc.onconnectionstatechange = null;
      pc.getSenders().forEach((s) => s.track?.stop());
      pc.close();
    }
    streamRef.current?.getTracks().forEach((t) => t.stop());
    const el = audioElRef.current;
    if (el) {
      el.pause();
      el.srcObject = null;
    }
    void audioCtxRef.current?.close().catch(() => undefined);
    dcRef.current = pcRef.current = streamRef.current = audioElRef.current = audioCtxRef.current = null;
    inputAnalyser.current = outputAnalyser.current = null;
  }, []);

  const saveTranscript = useCallback(
    async (session: LiveSession | null) => {
      const batches = transcriptBatches(turnsRef.current);
      if (!session || !batches.length) return;
      setTranscriptSave('saving');
      try {
        for (const batch of batches) await aiApi.post<void>('/voice/transcript', { sessionId: session.sessionId, conversationId: session.conversationId, turns: batch });
        setTranscriptSave('saved');
      } catch {
        setTranscriptSave('error');
      }
      void qc.invalidateQueries({ queryKey: ['ai'] });
    },
    [qc],
  );

  const hangUp = useCallback(
    (reason: VoiceEndReason = 'user') => {
      const s = statusRef.current;
      if (s !== 'connecting' && s !== 'live') return;
      genRef.current++; // descarta respuestas en vuelo de esta llamada
      teardown();
      setEndReason(reason);
      setStatus('ended');
      void saveTranscript(sessionRef.current);
    },
    [saveTranscript, setStatus, teardown],
  );

  const fail = useCallback(
    (gen: number, message: string) => {
      if (gen !== genRef.current) return;
      genRef.current++;
      teardown();
      setError(message);
      setStatus('error');
      void saveTranscript(sessionRef.current);
    },
    [saveTranscript, setStatus, teardown],
  );

  const sendEvents = useCallback((events: Record<string, unknown>[]) => {
    const dc = dcRef.current;
    if (dc?.readyState !== 'open') return;
    events.forEach((e) => dc.send(JSON.stringify(e)));
  }, []);

  const runTool = useCallback(
    async (gen: number, call: { callId: string; name: string; arguments: string }) => {
      const session = sessionRef.current;
      if (!session || handledCalls.current.has(call.callId)) return;
      handledCalls.current.add(call.callId);
      setTools((ts) => [...ts, { callId: call.callId, name: call.name, status: 'running' }]);
      let result: VoiceToolCallResult;
      try {
        result = await aiApi.post<VoiceToolCallResult>('/voice/tool-call', {
          sessionId: session.sessionId,
          conversationId: session.conversationId,
          callId: call.callId,
          name: call.name,
          arguments: call.arguments,
        });
      } catch (e) {
        result = { status: 'error', code: e instanceof ApiError ? e.code : 'network', detail: errorMessage(e) };
      }
      if (gen !== genRef.current) return;
      const st: VoiceToolActivity['status'] = result.status === 'ok' ? 'ok' : result.status === 'pending_confirmation' ? 'pending' : 'error';
      setTools((ts) => ts.map((t) => (t.callId === call.callId ? { ...t, status: st } : t)));
      if (result.status === 'pending_confirmation') {
        // La escritura queda pendiente en el servidor (BR-AI-006); en pantalla se confirma con la tarjeta existente.
        onProposalRef.current({ id: result.toolCallId, tool: result.tool ?? call.name, args: result.args ?? safeArgs(call.arguments), status: 'pending' });
      }
      sendEvents(toolResultEvents(session.provider, call.callId, toolOutputForModel(result)));
    },
    [sendEvents],
  );

  const attachAnalyser = useCallback((stream: MediaStream, target: typeof inputAnalyser) => {
    const ctx = audioCtxRef.current;
    if (!ctx) return;
    try {
      const node = ctx.createAnalyser();
      node.fftSize = 512;
      ctx.createMediaStreamSource(stream).connect(node);
      target.current = { node, buf: new Uint8Array(new ArrayBuffer(node.fftSize)) };
    } catch {
      /* sin medidor de nivel: el orbe queda estático */
    }
  }, []);

  const start = useCallback(async () => {
    if (statusRef.current === 'connecting' || statusRef.current === 'live') return;
    const gen = ++genRef.current;
    const startedAt = Date.now();
    turnsRef.current = [];
    handledCalls.current = new Set();
    sessionRef.current = null;
    setTurns([]);
    setTools([]);
    setError(null);
    setMuted(false);
    setElapsed(0);
    setEndReason(null);
    setTranscriptSave('idle');
    setStatus('connecting');

    if (!navigator.mediaDevices?.getUserMedia || typeof RTCPeerConnection === 'undefined') {
      fail(gen, 'Este navegador no permite llamadas de voz.');
      return;
    }

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    } catch (e) {
      fail(gen, micErrorMessage(e));
      return;
    }
    if (gen !== genRef.current) {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }
    streamRef.current = stream;

    try {
      const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (Ctx) audioCtxRef.current = new Ctx();
      attachAnalyser(stream, inputAnalyser);

      const pc = new RTCPeerConnection();
      pcRef.current = pc;
      stream.getAudioTracks().forEach((t) => pc.addTrack(t, stream));
      pc.ontrack = (e) => {
        const remote = e.streams[0] ?? new MediaStream([e.track]);
        const el = audioElRef.current ?? new Audio();
        el.autoplay = true;
        el.srcObject = remote;
        audioElRef.current = el;
        void el.play().catch(() => undefined);
        attachAnalyser(remote, outputAnalyser);
      };
      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'failed') fail(gen, 'Se perdió la conexión de la llamada.');
      };

      const dc = pc.createDataChannel('oai-events');
      dcRef.current = dc;
      dc.onopen = () => {
        if (gen === genRef.current && statusRef.current === 'connecting') setStatus('live');
      };
      dc.onclose = () => {
        if (gen === genRef.current && statusRef.current === 'live') fail(gen, 'El proveedor de voz cerró la llamada.');
      };
      dc.onmessage = (m: MessageEvent) => {
        if (gen !== genRef.current) return;
        const action = dispatchVoiceEvent(m.data);
        if (action.kind === 'transcript') {
          turnsRef.current = appendTranscript(turnsRef.current, action.role, action.delta, new Date());
          setTurns(turnsRef.current);
        } else if (action.kind === 'function_call') void runTool(gen, action);
      };

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      // aiApi: Authorization + X-Company-Id de la empresa activa y refresh ante 401
      const session = await aiApi.post<VoiceSessionResponse>('/voice/session', { sdp: offer.sdp });
      if (gen !== genRef.current) return;
      sessionRef.current = { sessionId: session.sessionId, conversationId: session.conversationId, provider: session.provider };
      await pc.setRemoteDescription({ type: 'answer', sdp: session.sdp });
      if (gen !== genRef.current) return;

      // BR-AI-007: el frontend cuelga al llegar al máximo (contado desde antes de crear la sesión)
      const max = session.voiceMaxSeconds && session.voiceMaxSeconds > 0 ? session.voiceMaxSeconds : DEFAULT_VOICE_MAX_SECONDS;
      setMaxSeconds(max);
      timers.current.tick = setInterval(() => setElapsed(Math.min(max, (Date.now() - startedAt) / 1000)), 500);
      timers.current.deadline = setTimeout(() => hangUp('timeout'), Math.max(0, max * 1000 - (Date.now() - startedAt)));
    } catch (e) {
      fail(gen, e instanceof ApiError ? e.detail : `No fue posible iniciar la llamada: ${errorMessage(e)}`);
    }
  }, [attachAnalyser, fail, hangUp, runTool, setStatus]);

  const toggleMute = useCallback(() => {
    setMuted((m) => {
      const next = !m;
      streamRef.current?.getAudioTracks().forEach((t) => (t.enabled = !next));
      return next;
    });
  }, []);

  /** Vuelve a la vista de chat después de una llamada terminada o fallida. */
  const reset = useCallback(() => {
    if (statusRef.current === 'connecting' || statusRef.current === 'live') return;
    setStatus('idle');
    setError(null);
  }, [setStatus]);

  /** Niveles de audio actuales (lectura directa del AnalyserNode, para animar sin re-render). */
  const getLevels = useCallback(
    (): AudioLevels => ({
      input: rms(inputAnalyser.current?.node ?? null, inputAnalyser.current?.buf ?? null),
      output: rms(outputAnalyser.current?.node ?? null, outputAnalyser.current?.buf ?? null),
    }),
    [],
  );

  // Cerrar el panel o cambiar de vista cuelga y guarda lo conversado
  const hangUpRef = useRef(hangUp);
  hangUpRef.current = hangUp;
  useEffect(() => () => hangUpRef.current('unmount'), []);

  return { status, error, turns, tools, muted, elapsed, maxSeconds, endReason, transcriptSave, start, hangUp, toggleMute, reset, getLevels };
}

export type VoiceCall = ReturnType<typeof useVoiceCall>;
