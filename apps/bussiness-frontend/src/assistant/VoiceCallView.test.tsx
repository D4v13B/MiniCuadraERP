import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { VoiceCall } from './useVoiceCall';
import { VoiceCallView } from './VoiceCallView';

function fakeCall(over: Partial<VoiceCall> = {}): VoiceCall {
  return {
    status: 'live',
    error: null,
    turns: [
      { id: 't1', role: 'user', text: '¿Cuánto voy a vender?', at: '2026-12-14T15:00:00.000Z' },
      { id: 't2', role: 'assistant', text: 'Unos doce mil dólares.', at: '2026-12-14T15:00:03.000Z' },
    ],
    tools: [{ callId: 'c1', name: 'get_sales_forecast', status: 'ok' }],
    muted: false,
    elapsed: 75,
    maxSeconds: 600,
    endReason: null,
    transcriptSave: 'idle',
    start: vi.fn(async () => undefined),
    hangUp: vi.fn(),
    toggleMute: vi.fn(),
    reset: vi.fn(),
    getLevels: () => ({ input: 0, output: 0 }),
    ...over,
  };
}

describe('VoiceCallView', () => {
  it('muestra cronómetro, transcripción en vivo accesible y controles con etiqueta', async () => {
    const call = fakeCall();
    render(
      <VoiceCallView call={call} onBackToChat={vi.fn()} onCallAgain={vi.fn()}>
        <div>tarjeta de confirmación</div>
      </VoiceCallView>,
    );
    expect(screen.getByRole('status')).toHaveTextContent('En llamada');
    expect(screen.getByText('01:15')).toBeInTheDocument();
    const log = screen.getByRole('log', { name: 'Transcripción de la llamada' });
    expect(log).toHaveAttribute('aria-live', 'polite');
    expect(within(log).getByText('¿Cuánto voy a vender?')).toBeInTheDocument();
    expect(screen.getByText('tarjeta de confirmación')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Colgar' })).toHaveFocus();

    await userEvent.click(screen.getByRole('button', { name: 'Silenciar micrófono' }));
    expect(call.toggleMute).toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Colgar' }));
    expect(call.hangUp).toHaveBeenCalledWith('user');
  });

  it('avisa los últimos 30 s y explica el corte por duración máxima', () => {
    const { rerender } = render(<VoiceCallView call={fakeCall({ elapsed: 580 })} onBackToChat={vi.fn()} onCallAgain={vi.fn()} />);
    expect(screen.getByRole('alert')).toHaveTextContent('La llamada terminará en 20 s');
    rerender(<VoiceCallView call={fakeCall({ status: 'ended', endReason: 'timeout', elapsed: 600, transcriptSave: 'saved' })} onBackToChat={vi.fn()} onCallAgain={vi.fn()} />);
    expect(screen.getByText(/duración máxima/)).toBeInTheDocument();
    expect(screen.getByText('Transcripción guardada en el historial.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Volver al chat' })).toHaveFocus();
  });

  it('en error muestra el motivo y permite volver al chat', async () => {
    const back = vi.fn();
    render(<VoiceCallView call={fakeCall({ status: 'error', error: 'Permita el acceso al micrófono para iniciar la llamada.', turns: [], tools: [] })} onBackToChat={back} onCallAgain={vi.fn()} />);
    expect(screen.getByRole('alert')).toHaveTextContent('Permita el acceso al micrófono');
    await userEvent.click(screen.getByRole('button', { name: 'Volver al chat' }));
    expect(back).toHaveBeenCalled();
  });
});
