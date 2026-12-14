import { useCallback, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AI_BASE, aiApi, errorMessage, rawFetch, toApiError } from '../lib/api';
import { readSseStream } from '../lib/sse';
import { invalidatePaths } from '../lib/queries';
import { applyChatEvent, newAssistantMessage, type ChatMessage, type Proposal, type ProposalStatus } from './chat-state';
import { invalidationsForTool } from './tool-labels';

let seq = 0;
const nextId = () => `m${++seq}`;

export interface ChatLimit {
  detail: string;
}

export function useChat() {
  const qc = useQueryClient();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [busy, setBusy] = useState(false);
  const [limit, setLimit] = useState<ChatLimit | null>(null);
  const conversationId = useRef<string | undefined>(undefined);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => () => abortRef.current?.abort(), []);

  const patch = useCallback((id: string, fn: (m: ChatMessage) => ChatMessage) => {
    setMessages((ms) => ms.map((m) => (m.id === id ? fn(m) : m)));
  }, []);

  const send = useCallback(
    async (text: string) => {
      const message = text.trim();
      if (!message || busy) return;
      setLimit(null);
      const assistantId = nextId();
      setMessages((ms) => [...ms, { id: nextId(), role: 'user', text: message, citations: [], tools: [], proposals: [] }, newAssistantMessage(assistantId)]);
      setBusy(true);
      const ctrl = new AbortController();
      abortRef.current = ctrl;
      try {
        const res = await rawFetch(`${AI_BASE}/chat`, {
          method: 'POST',
          body: { message, conversationId: conversationId.current },
          headers: { Accept: 'text/event-stream' },
          signal: ctrl.signal,
        });
        if (!res.ok || !res.body) {
          const err = await toApiError(res);
          if (err.status === 429) {
            setLimit({ detail: err.detail });
            setMessages((ms) => ms.filter((m) => m.id !== assistantId));
            return;
          }
          patch(assistantId, (m) => ({ ...m, streaming: false, error: { code: err.code, detail: err.detail } }));
          return;
        }
        await readSseStream(
          res.body,
          (ev) => {
            setMessages((ms) => ms.map((m) => (m.id === assistantId ? applyChatEvent(m, ev).msg : m)));
            if (ev.event === 'conversation' || ev.event === 'done') {
              try {
                const id = JSON.parse(ev.data).conversationId;
                if (typeof id === 'string') conversationId.current = id;
              } catch {
                /* ignorar */
              }
            }
          },
          ctrl.signal,
        );
        patch(assistantId, (m) => (m.streaming ? { ...m, streaming: false } : m));
        void qc.invalidateQueries({ queryKey: ['ai', 'usage'] });
      } catch (e) {
        if (ctrl.signal.aborted) {
          patch(assistantId, (m) => ({ ...m, streaming: false }));
        } else {
          patch(assistantId, (m) => ({ ...m, streaming: false, error: { code: 'network', detail: errorMessage(e) } }));
        }
      } finally {
        abortRef.current = null;
        setBusy(false);
      }
    },
    [busy, patch, qc],
  );

  const stop = useCallback(() => abortRef.current?.abort(), []);

  const setProposal = useCallback((proposalId: string, fn: (p: ChatMessage['proposals'][number]) => ChatMessage['proposals'][number]) => {
    setMessages((ms) => ms.map((m) => (m.proposals.some((p) => p.id === proposalId) ? { ...m, proposals: m.proposals.map((p) => (p.id === proposalId ? fn(p) : p)) } : m)));
  }, []);

  const decide = useCallback(
    async (proposalId: string, tool: string, approve: boolean) => {
      setProposal(proposalId, (p) => ({ ...p, status: approve ? 'approving' : 'rejecting', error: undefined }));
      try {
        const res = await aiApi.post<{ id: string; status: ProposalStatus; result?: unknown }>(`/tool-calls/${proposalId}/${approve ? 'approve' : 'reject'}`);
        setProposal(proposalId, (p) => ({ ...p, status: res.status, result: res.result }));
        if (res.status === 'executed') await invalidatePaths(qc, [...invalidationsForTool(tool), '/audit-log']);
      } catch (e) {
        setProposal(proposalId, (p) => ({ ...p, status: 'pending', error: errorMessage(e) }));
      }
    },
    [qc, setProposal],
  );

  /** Propuesta creada durante una llamada de voz: queda en el historial del chat y se decide con decide(). */
  const addProposal = useCallback((proposal: Proposal) => {
    setMessages((ms) =>
      ms.some((m) => m.proposals.some((p) => p.id === proposal.id))
        ? ms
        : [...ms, { id: nextId(), role: 'assistant', channel: 'voice', text: '', citations: [], tools: [], proposals: [proposal] }],
    );
  }, []);

  const reset = useCallback(() => {
    abortRef.current?.abort();
    conversationId.current = undefined;
    setMessages([]);
    setLimit(null);
  }, []);

  return { messages, busy, limit, send, stop, decide, addProposal, reset };
}
