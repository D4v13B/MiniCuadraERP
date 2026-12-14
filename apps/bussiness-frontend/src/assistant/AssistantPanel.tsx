import { useCallback, useEffect, useId, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, BookOpen, Check, CheckCircle2, ChevronRight, CircleSlash, Loader2, Phone, RotateCcw, Send, Sparkles, Square, Wrench, X, XCircle } from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { aiApi } from '../lib/api';
import { useApiQuery } from '../lib/queries';
import { formatNumber } from '../lib/format';
import type { List, Product, ThirdParty, Warehouse } from '../lib/types';
import { Button, StatusBadge, cx } from '../components/ui';
import type { ChatMessage, Citation, Proposal, ToolActivity } from './chat-state';
import { argLabel, argValue, suggestionsForRole, toolLabel } from './tool-labels';
import { useChat } from './useChat';
import { useVoiceCall } from './useVoiceCall';
import { VoiceCallView } from './VoiceCallView';
import { isVoiceEnabled } from './voice-events';

/** Flag de build: sin VITE_VOICE_ENABLED=true el botón Llamar no se muestra (SPEC-08, plan de contingencia). */
const VOICE_ENABLED = isVoiceEnabled(import.meta.env.VITE_VOICE_ENABLED);

interface Usage {
  tokensToday: number;
  dailyLimit: number;
  requestsPerMinute: number;
  provider: string;
}

export function AssistantPanel({ onClose }: { onClose: () => void }) {
  const { me, companyId, can } = useAuth();
  const { messages, busy, limit, send, stop, decide, addProposal, reset } = useChat();
  // Propuestas de la llamada actual: se guardan en el chat (decide() y el historial) y se muestran en la pantalla de llamada
  const [voiceProposalIds, setVoiceProposalIds] = useState<string[]>([]);
  const onVoiceProposal = useCallback(
    (p: Proposal) => {
      addProposal(p);
      setVoiceProposalIds((ids) => (ids.includes(p.id) ? ids : [...ids, p.id]));
    },
    [addProposal],
  );
  const call = useVoiceCall({ onProposal: onVoiceProposal });
  const { hangUp } = call;
  // La API decide (ai:use en /voice/*); aquí solo se oculta el botón.
  const canCall = VOICE_ENABLED && can('ai:use');
  const inCall = call.status !== 'idle';
  const voiceProposals = useMemo(() => messages.flatMap((m) => (m.channel === 'voice' ? m.proposals : [])).filter((p) => voiceProposalIds.includes(p.id)), [messages, voiceProposalIds]);
  const [input, setInput] = useState('');
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const inputId = useId();
  const usage = useQuery({ queryKey: ['ai', 'usage', companyId], queryFn: () => aiApi.get<Usage>('/usage'), retry: false, staleTime: 30_000 });

  // Al cambiar de empresa, la conversación anterior deja de aplicar (y una llamada en curso se cuelga).
  useEffect(() => {
    hangUp('user');
    reset();
  }, [companyId, reset, hangUp]);

  function startCall() {
    setVoiceProposalIds([]);
    void call.start();
  }

  function backToChat() {
    call.reset();
    setTimeout(() => inputRef.current?.focus(), 0);
  }
  useEffect(() => inputRef.current?.focus(), []);
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages]);

  function submit(e?: FormEvent) {
    e?.preventDefault();
    if (!input.trim() || busy) return;
    void send(input);
    setInput('');
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submit();
    }
  }

  const suggestions = suggestionsForRole(me?.role ?? '');

  return (
    <aside
      id="assistant-panel"
      aria-label="Asistente IA"
      onKeyDown={(e) => e.key === 'Escape' && !inCall && onClose()}
      className="fixed inset-0 z-40 flex flex-col border-l border-slate-200 bg-white sm:inset-y-0 sm:right-0 sm:left-auto sm:w-[26rem] lg:static lg:z-auto lg:w-[24rem] xl:w-[28rem]"
    >
      <header className="flex h-12 shrink-0 items-center gap-2 border-b border-slate-200 px-3">
        <Sparkles className="size-4 text-brand-600" aria-hidden />
        <h2 className="text-sm font-semibold text-slate-900">Asistente</h2>
        {usage.data && (
          <span className="ml-1 text-xs text-slate-400" title="Tokens consumidos hoy por la organización">
            {formatNumber(usage.data.tokensToday)} / {formatNumber(usage.data.dailyLimit)} tokens
          </span>
        )}
        <div className="ml-auto flex items-center gap-1">
          {messages.length > 0 && !inCall && (
            <button type="button" onClick={reset} className="rounded p-1.5 text-slate-500 hover:bg-slate-100" aria-label="Nueva conversación" title="Nueva conversación">
              <RotateCcw className="size-4" aria-hidden />
            </button>
          )}
          <button type="button" onClick={onClose} className="rounded p-1.5 text-slate-500 hover:bg-slate-100" aria-label="Cerrar asistente">
            <X className="size-4" aria-hidden />
          </button>
        </div>
      </header>

      {inCall ? (
        <VoiceCallView call={call} onBackToChat={backToChat} onCallAgain={startCall}>
          {voiceProposals.length > 0 ? voiceProposals.map((p) => <ProposalCard key={p.id} p={p} onDecide={decide} />) : null}
        </VoiceCallView>
      ) : (
        <>
          <div ref={scrollRef} className="flex-1 space-y-4 overflow-y-auto px-3 py-4" aria-live="polite" aria-busy={busy}>
            {messages.length === 0 && (
              <div>
                <p className="text-sm text-slate-600">
                  Hola{me ? `, ${me.user.name.split(' ')[0]}` : ''}. Pregunte por cifras del negocio o por cómo hacer algo en CuadraERP. Las acciones que modifican datos siempre le pedirán
                  confirmación.
                </p>
                <p className="mt-4 mb-2 text-xs font-semibold tracking-wide text-slate-400 uppercase">Sugerencias</p>
                <ul className="flex flex-col gap-1.5">
                  {suggestions.map((s) => (
                    <li key={s}>
                      <button
                        type="button"
                        onClick={() => void send(s)}
                        className="w-full rounded-md border border-slate-200 px-3 py-2 text-left text-sm text-slate-700 hover:border-brand-200 hover:bg-brand-50"
                      >
                        {s}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {messages.map((m) => (m.role === 'user' ? <UserBubble key={m.id} text={m.text} /> : <AssistantMessage key={m.id} msg={m} onDecide={decide} />))}
          </div>

          {limit && (
            <div role="alert" className="mx-3 mb-2 flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
              <span>
                <strong className="font-semibold">Límite de uso alcanzado.</strong> {limit.detail}. Espere un momento antes de volver a intentar.
              </span>
            </div>
          )}

          <form onSubmit={submit} className="shrink-0 border-t border-slate-200 p-3">
            <label htmlFor={inputId} className="sr-only">
              Mensaje para el asistente
            </label>
            <div className="flex items-end gap-2">
              <textarea
                id={inputId}
                ref={inputRef}
                rows={2}
                maxLength={4000}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={onKeyDown}
                placeholder="Escriba su pregunta… (Enter para enviar)"
                className="input-erp resize-none"
              />
              {busy ? (
                <Button variant="secondary" onClick={stop} aria-label="Detener respuesta" icon={<Square className="size-4" aria-hidden />} />
              ) : (
                <Button type="submit" variant="primary" disabled={!input.trim()} aria-label="Enviar" icon={<Send className="size-4" aria-hidden />} />
              )}
              {canCall && <Button variant="secondary" onClick={startCall} disabled={busy} aria-label="Llamar al asistente por voz" title="Llamar" icon={<Phone className="size-4" aria-hidden />} />}
            </div>
            <p className="mt-1.5 text-[11px] text-slate-400">El asistente usa sus mismos permisos. Verifique las cifras importantes.</p>
          </form>
        </>
      )}
    </aside>
  );
}

function UserBubble({ text }: { text: string }) {
  return (
    <div className="flex justify-end">
      <p className="max-w-[85%] rounded-lg rounded-br-sm bg-brand-600 px-3 py-2 text-sm whitespace-pre-wrap text-white">{text}</p>
    </div>
  );
}

function AssistantMessage({ msg, onDecide }: { msg: ChatMessage; onDecide: (id: string, tool: string, approve: boolean) => void }) {
  const waiting = msg.streaming && !msg.text && !msg.tools.length && !msg.proposals.length;
  return (
    <div className="space-y-2">
      {msg.channel === 'voice' && (
        <p className="inline-flex items-center gap-1.5 text-xs text-slate-500">
          <Phone className="size-3.5" aria-hidden /> Propuesta durante la llamada
        </p>
      )}
      {msg.tools.length > 0 && (
        <ul className="flex flex-wrap gap-1.5" aria-label="Consultas realizadas">
          {msg.tools.map((t, i) => (
            <ToolChip key={i} t={t} />
          ))}
        </ul>
      )}
      {waiting && (
        <p className="inline-flex items-center gap-2 text-sm text-slate-500">
          <Loader2 className="size-4 animate-spin" aria-hidden /> Pensando…
        </p>
      )}
      {msg.text && <p className={cx('text-sm leading-relaxed whitespace-pre-wrap text-slate-800', msg.streaming && 'caret')}>{msg.text}</p>}
      {msg.proposals.map((p) => (
        <ProposalCard key={p.id} p={p} onDecide={onDecide} />
      ))}
      {msg.citations.length > 0 && <Citations items={msg.citations} />}
      {msg.error && (
        <p role="alert" className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
          {msg.error.detail}
        </p>
      )}
    </div>
  );
}

function ToolChip({ t }: { t: ToolActivity }) {
  const label = toolLabel(t.tool);
  return (
    <li
      title={t.preview}
      className={cx(
        'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs',
        t.status === 'running' && 'border-brand-200 bg-brand-50 text-brand-700',
        t.status === 'ok' && 'border-slate-200 bg-slate-50 text-slate-600',
        t.status === 'error' && 'border-red-200 bg-red-50 text-red-700',
      )}
    >
      {t.status === 'running' ? <Loader2 className="size-3 animate-spin" aria-hidden /> : t.status === 'ok' ? <Check className="size-3" aria-hidden /> : <XCircle className="size-3" aria-hidden />}
      {t.status === 'running' ? `consultando ${label}…` : t.status === 'ok' ? `consultó ${label}` : `error al consultar ${label}`}
    </li>
  );
}

function Citations({ items }: { items: Citation[] }) {
  return (
    <div className="rounded-md border border-slate-200">
      <p className="flex items-center gap-1.5 border-b border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-600">
        <BookOpen className="size-3.5" aria-hidden /> Fuentes
      </p>
      <ul className="divide-y divide-slate-100">
        {items.map((c) => (
          <li key={c.n}>
            <details className="group">
              <summary className="flex cursor-pointer list-none items-center gap-1.5 px-2.5 py-1.5 text-xs text-slate-700 hover:bg-slate-50 [&::-webkit-details-marker]:hidden">
                <ChevronRight className="size-3 shrink-0 transition-transform group-open:rotate-90" aria-hidden />
                <span className="font-semibold text-brand-700">[{c.n}]</span>
                <span className="truncate">
                  {c.title}
                  {c.heading && c.heading !== c.title ? ` — ${c.heading}` : ''}
                </span>
              </summary>
              <div className="space-y-1 px-2.5 pb-2 pl-7 text-xs text-slate-600">
                <p className="font-mono text-[11px] break-all text-slate-500">
                  {c.source} · relevancia {Math.round((c.score ?? 0) * 100)}%
                </p>
                {c.excerpt && <p className="whitespace-pre-wrap">{c.excerpt}</p>}
              </div>
            </details>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Resuelve IDs a nombres legibles cuando el usuario puede leer esos catálogos. */
function useNameLookup(args: Record<string, unknown>) {
  const { can } = useAuth();
  const flat = JSON.stringify(args);
  const needs = (k: string) => flat.includes(`"${k}"`);
  const products = useApiQuery<List<Product>>(needs('productId') && can('products:read') ? '/products?limit=200' : null);
  const customers = useApiQuery<List<ThirdParty>>(needs('customerId') && can('third_parties:read') ? '/third-parties?limit=200' : null);
  const warehouses = useApiQuery<List<Warehouse>>(needs('warehouseId') && can('inventory:read') ? '/warehouses' : null);
  return useMemo(() => {
    const map = new Map<string, string>();
    products.data?.data.forEach((p) => map.set(p.id, `${p.sku} · ${p.name}`));
    customers.data?.data.forEach((c) => map.set(c.id, c.name));
    warehouses.data?.data.forEach((w) => map.set(w.id, w.name));
    return map;
  }, [products.data, customers.data, warehouses.data]);
}

function ArgsList({ args, names }: { args: Record<string, unknown>; names: Map<string, string> }) {
  const entries = Object.entries(args).filter(([, v]) => v !== undefined && v !== null && v !== '');
  if (!entries.length) return <p className="text-xs text-slate-500">Sin parámetros.</p>;
  const show = (k: string, v: unknown) => (typeof v === 'string' && names.has(v) ? names.get(v)! : argValue(k, v));
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
      {entries.map(([k, v]) =>
        k === 'lines' && Array.isArray(v) ? (
          <div key={k} className="col-span-2">
            <dt className="font-medium text-slate-500">{argLabel(k)}</dt>
            <dd>
              <ol className="mt-1 space-y-1">
                {v.map((line, i) => (
                  <li key={i} className="rounded border border-slate-200 bg-white px-2 py-1">
                    {Object.entries(line as Record<string, unknown>)
                      .map(([lk, lv]) => `${argLabel(lk)}: ${show(lk, lv)}`)
                      .join(' · ')}
                  </li>
                ))}
              </ol>
            </dd>
          </div>
        ) : (
          <div key={k} className="contents">
            <dt className="font-medium text-slate-500">{argLabel(k)}</dt>
            <dd className="break-words text-slate-800">{show(k, v)}</dd>
          </div>
        ),
      )}
    </dl>
  );
}

function ProposalCard({ p, onDecide }: { p: Proposal; onDecide: (id: string, tool: string, approve: boolean) => void }) {
  const names = useNameLookup(p.args);
  const busy = p.status === 'approving' || p.status === 'rejecting';
  const decided = p.status === 'executed' || p.status === 'failed' || p.status === 'rejected';
  return (
    <div
      className={cx('rounded-md border p-3', p.status === 'pending' || busy ? 'border-amber-300 bg-amber-50/60' : 'border-slate-200 bg-slate-50')}
      role="group"
      aria-label={`Acción propuesta: ${toolLabel(p.tool)}`}
    >
      <div className="mb-2 flex items-center gap-2">
        <Wrench className="size-4 text-amber-700" aria-hidden />
        <p className="text-sm font-semibold text-slate-900">Acción propuesta: {toolLabel(p.tool)}</p>
        {decided && (
          <span className="ml-auto">
            <StatusBadge status={p.status} />
          </span>
        )}
      </div>
      <p className="mb-2 font-mono text-[11px] text-slate-500">{p.tool}</p>
      <ArgsList args={p.args} names={names} />
      {p.error && (
        <p role="alert" className="mt-2 text-xs text-red-700">
          {p.error}
        </p>
      )}
      {!decided && (
        <div className="mt-3 flex gap-2">
          <Button size="sm" variant="primary" loading={p.status === 'approving'} disabled={busy} onClick={() => onDecide(p.id, p.tool, true)} icon={<CheckCircle2 className="size-3.5" aria-hidden />}>
            Confirmar
          </Button>
          <Button size="sm" loading={p.status === 'rejecting'} disabled={busy} onClick={() => onDecide(p.id, p.tool, false)} icon={<CircleSlash className="size-3.5" aria-hidden />}>
            Rechazar
          </Button>
        </div>
      )}
      {(p.status === 'executed' || p.status === 'failed') && p.result !== undefined && <ResultPreview ok={p.status === 'executed'} result={p.result} />}
    </div>
  );
}

function ResultPreview({ ok, result }: { ok: boolean; result: unknown }) {
  const r = (result ?? {}) as Record<string, unknown>;
  const summary = !ok
    ? String(r.detail ?? r.message ?? 'La API rechazó la acción.')
    : [r.name && `Nombre: ${r.name}`, r.number && `Número: ${r.number}`, r.status && `Estado: ${r.status}`, r.total !== undefined && `Total: ${r.total}`, r.id && `ID: ${r.id}`]
        .filter(Boolean)
        .join(' · ') || 'Acción ejecutada.';
  return (
    <div className={cx('mt-2 rounded border px-2 py-1.5 text-xs', ok ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-red-200 bg-red-50 text-red-700')}>
      <p>{summary}</p>
      <details className="mt-1">
        <summary className="cursor-pointer text-[11px] opacity-70">Ver respuesta completa</summary>
        <pre className="mt-1 max-h-40 overflow-auto font-mono text-[11px] whitespace-pre-wrap">{JSON.stringify(result, null, 2)}</pre>
      </details>
    </div>
  );
}
