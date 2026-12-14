import type { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { withTenantTx, sql } from '@cuadra/db';
import { allowedTools, isWriteTool } from '@cuadra/shared';
import { Ajv, type ValidateFunction } from 'ajv';
import type { AiContext } from './auth.js';
import type { ToolSpec } from './llm.js';
import { callTool } from './mcp-client.js';

/**
 * Ejecución de una tool pedida por el LLM, compartida por el chat (SPEC-06) y el modo llamada (SPEC-08).
 * Un solo lugar para: filtro por permisos (BR-AI-001), validación AJV (F3), propuesta pendiente para
 * escrituras (BR-AI-002 / BR-AI-006), lectura vía MCP con el JWT del usuario y truncado del resultado.
 */

const ajv = new Ajv({ allErrors: false, strict: false });
const validators = new Map<string, ValidateFunction>();
function validatorFor(t: ToolSpec) {
  // La clave incluye el schema: el catálogo MCP podría cambiar entre despliegues
  const key = `${t.name}:${JSON.stringify(t.parameters)}`;
  if (!validators.has(key)) validators.set(key, ajv.compile(t.parameters));
  return validators.get(key)!;
}

/** Neutraliza delimitadores para que un documento o un resultado no pueda "cerrar" el bloque de datos (F5). */
export const neutralize = (s: string) => s.replace(/<\/?\s*(documentacion|resultado)[^>]*>/gi, '[etiqueta removida]');

/** Tamaño máximo del resultado de una tool que llega al modelo (chat y voz). */
export const MAX_TOOL_CHARS = 6000;
const OPEN = '<resultado>';
const CLOSE = '</resultado>';

/** F5/F9: el resultado entra delimitado como dato y acotado en tamaño (incluidas las etiquetas). */
export function formatToolOutput(data: unknown): string {
  const inner = neutralize(typeof data === 'string' ? data : JSON.stringify(data) ?? 'null');
  return `${OPEN}${inner.slice(0, MAX_TOOL_CHARS - OPEN.length - CLOSE.length)}${CLOSE}`;
}

export const ctxTx = (ai: AiContext) => ({ tenantId: ai.tenantId, companyId: ai.companyId, userId: ai.userId });

/** Catálogo MCP filtrado por los permisos efectivos del usuario (AC-AI-001, BR-AI-007 b). */
export function filterToolsByPermissions(catalog: ToolSpec[], permissions: readonly string[]): ToolSpec[] {
  const permitted = new Set<string>(allowedTools(permissions));
  return catalog.filter((t) => permitted.has(t.name));
}

export type ToolRunResult =
  | { status: 'ok'; ok: boolean; data: unknown; output: string }
  | { status: 'pending_confirmation'; toolCallId: string; tool: string; args: Record<string, unknown> }
  | { status: 'error'; code: 'tool_not_allowed' | 'validation_error'; detail: string };

export interface ToolRunInput {
  conversationId: string;
  name: string;
  /** Argumentos en texto JSON, tal como los emite el modelo. */
  arguments: string;
  /** Tools ya filtradas por permisos (filterToolsByPermissions). */
  tools: ToolSpec[];
}

export interface ToolRunHooks {
  /** Se invoca justo antes de ejecutar una lectura por MCP (el chat emite `tool_call`). */
  beforeRead?: (name: string, args: Record<string, unknown>) => void;
}

export async function runToolCall(ai: AiContext, mcp: Client, input: ToolRunInput, hooks: ToolRunHooks = {}): Promise<ToolRunResult> {
  // BR-AI-001: se vuelve a comprobar contra los permisos efectivos de esta petición
  const permitted = new Set<string>(allowedTools(ai.permissions));
  const spec = input.tools.find((t) => t.name === input.name);
  if (!permitted.has(input.name) || !spec) return { status: 'error', code: 'tool_not_allowed', detail: `La tool ${input.name} no está permitida` };

  // F3: argumentos JSON válidos y conformes al schema de la tool antes de proponer o ejecutar
  let args: Record<string, unknown>;
  try {
    const parsed = JSON.parse(input.arguments || '{}');
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('no es un objeto');
    args = parsed as Record<string, unknown>;
  } catch {
    return { status: 'error', code: 'validation_error', detail: 'JSON inválido' };
  }
  const validate = validatorFor(spec);
  if (!validate(args)) return { status: 'error', code: 'validation_error', detail: ajv.errorsText(validate.errors) };

  if (isWriteTool(input.name)) {
    // BR-AI-002 / BR-AI-006: la escritura NUNCA se ejecuta aquí; queda pendiente de confirmación en pantalla
    const toolCallId = await withTenantTx(ctxTx(ai), async (t) => {
      const r = await t.execute(sql`
        INSERT INTO ai_tool_calls (tenant_id, company_id, user_id, conversation_id, tool, args)
        VALUES (${ai.tenantId}, ${ai.companyId}, ${ai.userId}, ${input.conversationId}, ${input.name}, ${JSON.stringify(args)}::jsonb) RETURNING id`);
      return r.rows[0].id as string;
    });
    return { status: 'pending_confirmation', toolCallId, tool: input.name, args };
  }

  hooks.beforeRead?.(input.name, args);
  const res = await callTool(mcp, input.name, args);
  return { status: 'ok', ok: res.ok, data: res.data, output: formatToolOutput(res.data) };
}
