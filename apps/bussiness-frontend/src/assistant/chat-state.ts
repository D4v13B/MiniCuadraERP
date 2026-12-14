import type { SseEvent } from '../lib/sse';

export interface Citation {
  n: number;
  source: string;
  title: string;
  heading: string;
  score: number;
  excerpt: string;
}

export interface ToolActivity {
  tool: string;
  args: Record<string, unknown>;
  status: 'running' | 'ok' | 'error';
  preview?: string;
}

export type ProposalStatus = 'pending' | 'approving' | 'rejecting' | 'executed' | 'failed' | 'rejected';
export interface Proposal {
  id: string;
  tool: string;
  args: Record<string, unknown>;
  status: ProposalStatus;
  result?: unknown;
  error?: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  /** 'voice' = propuesta registrada durante una llamada (SPEC-08). */
  channel?: 'chat' | 'voice';
  text: string;
  streaming?: boolean;
  citations: Citation[];
  tools: ToolActivity[];
  proposals: Proposal[];
  error?: { code: string; detail: string };
}

export function newAssistantMessage(id: string): ChatMessage {
  return { id, role: 'assistant', text: '', streaming: true, citations: [], tools: [], proposals: [] };
}

function parseData(data: string): Record<string, unknown> {
  try {
    const v = JSON.parse(data);
    return v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/**
 * Aplica un evento SSE del orquestador al mensaje del asistente en curso (función pura).
 * Devuelve además el conversationId si el evento lo trae.
 */
export function applyChatEvent(msg: ChatMessage, ev: SseEvent): { msg: ChatMessage; conversationId?: string } {
  const d = parseData(ev.data);
  switch (ev.event) {
    case 'conversation':
      return { msg, conversationId: typeof d.conversationId === 'string' ? d.conversationId : undefined };
    case 'citation':
      if (msg.citations.some((c) => c.n === d.n)) return { msg };
      return { msg: { ...msg, citations: [...msg.citations, d as unknown as Citation] } };
    case 'token':
      return { msg: { ...msg, text: msg.text + String(d.text ?? '') } };
    case 'tool_call':
      return { msg: { ...msg, tools: [...msg.tools, { tool: String(d.tool), args: (d.args as Record<string, unknown>) ?? {}, status: 'running' }] } };
    case 'tool_result': {
      const tools = [...msg.tools];
      // El resultado corresponde a la última llamada en curso de esa tool.
      for (let i = tools.length - 1; i >= 0; i--) {
        if (tools[i].tool === d.tool && tools[i].status === 'running') {
          tools[i] = { ...tools[i], status: d.ok ? 'ok' : 'error', preview: typeof d.preview === 'string' ? d.preview : undefined };
          break;
        }
      }
      return { msg: { ...msg, tools } };
    }
    case 'tool_proposed':
      return {
        msg: { ...msg, proposals: [...msg.proposals, { id: String(d.id), tool: String(d.tool), args: (d.args as Record<string, unknown>) ?? {}, status: 'pending' }] },
      };
    case 'done':
      return {
        msg: { ...msg, streaming: false, tools: msg.tools.map((t) => (t.status === 'running' ? { ...t, status: 'ok' } : t)) },
        conversationId: typeof d.conversationId === 'string' ? d.conversationId : undefined,
      };
    case 'error':
      return {
        msg: { ...msg, streaming: false, error: { code: String(d.code ?? 'ai_error'), detail: String(d.detail ?? 'El asistente no pudo completar la respuesta') } },
      };
    default:
      return { msg };
  }
}
