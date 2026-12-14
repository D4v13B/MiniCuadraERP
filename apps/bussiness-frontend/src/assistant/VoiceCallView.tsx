import { useEffect, useRef, type ReactNode } from 'react';
import { AlertTriangle, Check, CheckCircle2, Loader2, MessageSquare, Mic, MicOff, Phone, PhoneOff, Wrench, XCircle } from 'lucide-react';
import { Button, cx } from '../components/ui';
import { toolLabel } from './tool-labels';
import { formatDuration } from './voice-events';
import type { VoiceCall, VoiceToolActivity } from './useVoiceCall';

const STATUS_TEXT: Record<VoiceCall['status'], string> = {
  idle: 'Lista para llamar',
  connecting: 'Conectando…',
  live: 'En llamada',
  ended: 'Llamada terminada',
  error: 'No fue posible continuar la llamada',
};

function prefersReducedMotion() {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** Orbe que crece con el nivel de audio (AnalyserNode). Se anima por estilo directo, sin re-render por cuadro. */
function Orb({ call }: { call: VoiceCall }) {
  const ref = useRef<HTMLDivElement>(null);
  const active = call.status === 'live' || call.status === 'connecting';
  const { getLevels } = call;

  useEffect(() => {
    const el = ref.current;
    if (!el || !active || prefersReducedMotion() || typeof requestAnimationFrame !== 'function') return;
    let frame = 0;
    let smooth = 0;
    const loop = () => {
      const { input, output } = getLevels();
      const level = Math.max(input, output);
      smooth = smooth * 0.75 + level * 0.25;
      el.style.transform = `scale(${(1 + smooth * 0.35).toFixed(3)})`;
      el.style.boxShadow = `0 0 ${Math.round(12 + smooth * 48)}px ${Math.round(smooth * 18)}px rgb(20 163 148 / ${(0.25 + smooth * 0.4).toFixed(2)})`;
      el.dataset.speaker = output > input && output > 0.05 ? 'assistant' : input > 0.05 ? 'user' : 'none';
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(frame);
      el.style.transform = '';
      el.style.boxShadow = '';
    };
  }, [active, getLevels]);

  return (
    <div className="relative flex size-36 items-center justify-center" aria-hidden>
      {call.status === 'connecting' && <span className="absolute inset-2 animate-ping rounded-full bg-brand-200/60" />}
      <div
        ref={ref}
        className={cx(
          'size-28 rounded-full transition-[background] duration-300 will-change-transform',
          active ? 'bg-[radial-gradient(circle_at_35%_30%,var(--color-brand-200),var(--color-brand-500)_55%,var(--color-brand-800))]' : 'bg-slate-200',
          call.status === 'error' && 'bg-red-100',
        )}
      />
    </div>
  );
}

function ToolStatus({ t }: { t: VoiceToolActivity }) {
  const label = toolLabel(t.name);
  const text = { running: `consultando ${label}…`, ok: `consultó ${label}`, pending: `${label}: pendiente de confirmar`, error: `error en ${label}` }[t.status];
  return (
    <li
      className={cx(
        'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs',
        t.status === 'running' && 'border-brand-200 bg-brand-50 text-brand-700',
        t.status === 'ok' && 'border-slate-200 bg-slate-50 text-slate-600',
        t.status === 'pending' && 'border-amber-300 bg-amber-50 text-amber-800',
        t.status === 'error' && 'border-red-200 bg-red-50 text-red-700',
      )}
    >
      {t.status === 'running' ? (
        <Loader2 className="size-3 animate-spin" aria-hidden />
      ) : t.status === 'ok' ? (
        <Check className="size-3" aria-hidden />
      ) : t.status === 'pending' ? (
        <Wrench className="size-3" aria-hidden />
      ) : (
        <XCircle className="size-3" aria-hidden />
      )}
      {text}
    </li>
  );
}

/**
 * Pantalla de llamada dentro del panel del asistente. `children` son las tarjetas de confirmación existentes
 * (ProposalCard + decide() de useChat): ninguna escritura se ejecuta por voz (BR-AI-006).
 */
export function VoiceCallView({ call, onBackToChat, onCallAgain, children }: { call: VoiceCall; onBackToChat: () => void; onCallAgain: () => void; children?: ReactNode }) {
  const transcriptRef = useRef<HTMLDivElement>(null);
  const controlsRef = useRef<HTMLDivElement>(null);
  const active = call.status === 'connecting' || call.status === 'live';
  const remaining = Math.ceil(call.maxSeconds - call.elapsed);

  useEffect(() => {
    const el = transcriptRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [call.turns, call.tools]);

  // Foco en la acción principal de cada estado
  useEffect(() => {
    controlsRef.current?.querySelector<HTMLButtonElement>(`[data-action="${active ? 'hangup' : 'back'}"]`)?.focus();
  }, [active]);

  return (
    <section aria-label="Llamada con el asistente" className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-col items-center gap-3 border-b border-slate-200 bg-gradient-to-b from-brand-50 to-white px-3 py-5">
        <Orb call={call} />
        <div className="text-center">
          <p className="text-sm font-semibold text-slate-900" role="status">
            {STATUS_TEXT[call.status]}
          </p>
          {call.status !== 'idle' && call.status !== 'error' && (
            <p className="num mt-0.5 text-center font-mono text-xs text-slate-500">
              <span aria-label={`Duración ${formatDuration(call.elapsed)}`}>{formatDuration(call.elapsed)}</span>
              <span aria-hidden> / {formatDuration(call.maxSeconds)}</span>
            </p>
          )}
        </div>

        {call.status === 'live' && remaining <= 30 && (
          <p role="alert" className="flex items-center gap-1.5 rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs text-amber-900">
            <AlertTriangle className="size-3.5" aria-hidden /> La llamada terminará en {Math.max(0, remaining)} s.
          </p>
        )}
        {call.status === 'ended' && call.endReason === 'timeout' && <p className="text-xs text-slate-600">Se alcanzó la duración máxima de la llamada ({formatDuration(call.maxSeconds)}).</p>}
        {call.error && (
          <p role="alert" className="flex items-start gap-1.5 rounded-md border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs text-red-700">
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
            {call.error}
          </p>
        )}

        <div ref={controlsRef} className="flex items-center gap-2">
          {active ? (
            <>
              <Button
                variant="secondary"
                onClick={call.toggleMute}
                disabled={call.status !== 'live'}
                aria-pressed={call.muted}
                aria-label={call.muted ? 'Activar micrófono' : 'Silenciar micrófono'}
                icon={call.muted ? <MicOff className="size-4" aria-hidden /> : <Mic className="size-4" aria-hidden />}
              >
                {call.muted ? 'Activar' : 'Silenciar'}
              </Button>
              <Button data-action="hangup" variant="danger" onClick={() => call.hangUp('user')} aria-label="Colgar" icon={<PhoneOff className="size-4" aria-hidden />}>
                Colgar
              </Button>
            </>
          ) : (
            <>
              <Button data-action="back" variant="secondary" onClick={onBackToChat} icon={<MessageSquare className="size-4" aria-hidden />}>
                Volver al chat
              </Button>
              <Button variant="primary" onClick={onCallAgain} icon={<Phone className="size-4" aria-hidden />}>
                Llamar de nuevo
              </Button>
            </>
          )}
        </div>
        {call.muted && active && <p className="text-xs text-slate-500">Micrófono silenciado: el asistente no le escucha.</p>}
      </div>

      <div ref={transcriptRef} className="flex-1 space-y-3 overflow-y-auto px-3 py-4">
        <h3 className="text-xs font-semibold tracking-wide text-slate-400 uppercase">Transcripción</h3>
        <div role="log" aria-live="polite" aria-label="Transcripción de la llamada" className="space-y-2">
          {call.turns.length === 0 && <p className="text-sm text-slate-500">{active ? 'Hable cuando quiera; aquí verá lo que se diga.' : 'Sin transcripción.'}</p>}
          {call.turns.map((t) =>
            t.role === 'user' ? (
              <div key={t.id} className="flex justify-end">
                <p className="max-w-[85%] rounded-lg rounded-br-sm bg-brand-600 px-3 py-2 text-sm whitespace-pre-wrap text-white">
                  <span className="sr-only">Usted: </span>
                  {t.text}
                </p>
              </div>
            ) : (
              <p key={t.id} className="text-sm leading-relaxed whitespace-pre-wrap text-slate-800">
                <span className="sr-only">Asistente: </span>
                {t.text}
              </p>
            ),
          )}
        </div>
        {call.tools.length > 0 && (
          <ul className="flex flex-wrap gap-1.5" aria-label="Consultas durante la llamada">
            {call.tools.map((t) => (
              <ToolStatus key={t.callId} t={t} />
            ))}
          </ul>
        )}
        {children && (
          <div className="space-y-2">
            <h3 className="text-xs font-semibold tracking-wide text-slate-400 uppercase">Acciones para confirmar</h3>
            {children}
          </div>
        )}
        {call.status === 'ended' && call.transcriptSave !== 'idle' && (
          <p className={cx('flex items-center gap-1.5 text-xs', call.transcriptSave === 'error' ? 'text-red-700' : 'text-slate-500')} role="status">
            {call.transcriptSave === 'saving' && <Loader2 className="size-3.5 animate-spin" aria-hidden />}
            {call.transcriptSave === 'saved' && <CheckCircle2 className="size-3.5 text-brand-600" aria-hidden />}
            {call.transcriptSave === 'saving' ? 'Guardando la transcripción…' : call.transcriptSave === 'saved' ? 'Transcripción guardada en el historial.' : 'No fue posible guardar la transcripción.'}
          </p>
        )}
      </div>
    </section>
  );
}
