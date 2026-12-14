import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Modal, TextInput } from './ui';
import { parseCallbackHash } from '../pages/AuthCallbackPage';

function Harness() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)}>Abrir</button>
      <Modal open={open} onClose={() => setOpen(false)} title="Nuevo tercero" footer={<button>Guardar</button>}>
        <TextInput label="Nombre" />
      </Modal>
    </>
  );
}

describe('Modal', () => {
  it('es un diálogo etiquetado, enfoca el primer campo y se cierra con Escape devolviendo el foco', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const opener = screen.getByRole('button', { name: 'Abrir' });
    await user.click(opener);
    const dialog = screen.getByRole('dialog', { name: 'Nuevo tercero' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(screen.getByLabelText('Nombre')).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });
});

describe('TextInput', () => {
  it('asocia label y mensaje de error al campo', () => {
    render(<TextInput label="Correo" error="Correo inválido" />);
    const input = screen.getByLabelText('Correo');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAccessibleDescription('Correo inválido');
  });
});

describe('parseCallbackHash (SSO OIDC)', () => {
  it('lee los tokens del fragmento', () => {
    expect(parseCallbackHash('#accessToken=a.b.c&refreshToken=r123')).toEqual({ kind: 'tokens', accessToken: 'a.b.c', refreshToken: 'r123' });
  });
  it('lee el error y su detalle', () => {
    expect(parseCallbackHash('#error=access_denied&detail=Usuario%20no%20autorizado')).toEqual({ kind: 'error', code: 'access_denied', detail: 'Usuario no autorizado' });
  });
  it('usa un mensaje en español si el error no trae detalle', () => {
    expect(parseCallbackHash('#error=access_denied')).toMatchObject({ kind: 'error', detail: 'El proveedor de identidad rechazó el acceso.' });
  });
  it('sin tokens es un error', () => {
    expect(parseCallbackHash('')).toMatchObject({ kind: 'error', code: 'missing_tokens' });
  });
});
