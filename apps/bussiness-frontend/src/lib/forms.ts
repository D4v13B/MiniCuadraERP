/** Utilidades para validar formularios con los schemas Zod de @cuadra/shared. */

interface Issue {
  path: Array<string | number>;
  code: string;
  message: string;
  minimum?: number | bigint;
  maximum?: number | bigint;
  type?: string;
  validation?: string;
}

/** Traduce un issue de Zod a un mensaje en español. */
export function issueMessage(i: Issue): string {
  switch (i.code) {
    case 'invalid_type':
      return i.message.includes('Required') ? 'Campo requerido' : 'Valor inválido';
    case 'too_small':
      if (i.type === 'string') return Number(i.minimum) <= 1 ? 'Campo requerido' : `Mínimo ${i.minimum} caracteres`;
      if (i.type === 'array') return `Agregue al menos ${i.minimum}`;
      return 'Debe ser mayor que cero';
    case 'too_big':
      return i.type === 'string' ? `Máximo ${i.maximum} caracteres` : `Máximo ${i.maximum}`;
    case 'invalid_string':
      if (i.validation === 'email') return 'Correo inválido';
      if (i.validation === 'uuid') return 'Seleccione una opción';
      return 'Formato inválido';
    case 'invalid_enum_value':
      return 'Seleccione una opción válida';
    case 'not_multiple_of':
      return 'Máximo 4 decimales';
    case 'custom':
      return i.message;
    default:
      return i.message;
  }
}

/** Mapa ruta → mensaje (primer error por campo). Las rutas anidadas se unen con ".". */
export function fieldErrors(error: { issues: ReadonlyArray<object> }): Record<string, string> {
  const out: Record<string, string> = {};
  for (const i of error.issues as Issue[]) {
    const k = i.path.join('.');
    if (!(k in out)) out[k] = issueMessage(i);
  }
  return out;
}

/** Convierte strings vacías en undefined (los campos opcionales de los schemas no aceptan ""). */
export function blankToUndefined<T extends Record<string, unknown>>(o: T): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(o)) out[k] = typeof v === 'string' && v.trim() === '' ? undefined : v;
  return out as T;
}
