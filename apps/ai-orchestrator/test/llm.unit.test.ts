import { describe, expect, it } from 'vitest';
import { toResponsesInput, usesResponsesApi } from '../src/llm.js';

describe('SPEC-08: chat con GPT-6+ por la Responses API', () => {
  it('enruta GPT-6+ a /v1/responses y deja gpt-4o-mini en Chat Completions', () => {
    expect(usesResponsesApi('gpt-6.3-astra')).toBe(true);
    expect(usesResponsesApi('gpt-6.1-terra')).toBe(true);
    expect(usesResponsesApi('gpt-4o-mini')).toBe(false);
  });

  it('traduce system, user, tool_calls y resultados de tool al formato de Responses', () => {
    const { instructions, input } = toResponsesInput([
      { role: 'system', content: 'Reglas' },
      { role: 'system', content: '<documentacion>x</documentacion>' },
      { role: 'user', content: '¿Qué se agota?' },
      { role: 'assistant', content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: 'get_stockout_forecast', arguments: '{}' } }] },
      { role: 'tool', tool_call_id: 'c1', content: '<resultado>{}</resultado>' },
      { role: 'assistant', content: 'MON-024 se agota en 5 días.' },
    ]);
    expect(instructions).toBe('Reglas\n\n<documentacion>x</documentacion>');
    expect(input).toEqual([
      { role: 'user', content: '¿Qué se agota?' },
      { type: 'function_call', call_id: 'c1', name: 'get_stockout_forecast', arguments: '{}' },
      { type: 'function_call_output', call_id: 'c1', output: '<resultado>{}</resultado>' },
      { role: 'assistant', content: 'MON-024 se agota en 5 días.' },
    ]);
  });
});
