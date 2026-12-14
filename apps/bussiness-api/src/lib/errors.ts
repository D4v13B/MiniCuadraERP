import type { ErrorRequestHandler } from 'express';
import { ZodError } from 'zod';

export class AppError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public errors?: unknown,
  ) {
    super(message);
  }
}

export const badRequest = (detail: string, errors?: unknown) => new AppError(400, 'validation_error', detail, errors);
export const unauthorized = (detail = 'Credenciales inválidas o ausentes') => new AppError(401, 'unauthorized', detail);
export const forbidden = (detail = 'No tiene permiso para esta acción', code = 'forbidden') => new AppError(403, code, detail);
export const notFound = (what = 'Recurso') => new AppError(404, 'not_found', `${what} no encontrado`);
export const conflict = (code: string, detail: string) => new AppError(409, code, detail);

const TITLES: Record<number, string> = {
  400: 'Bad Request', 401: 'Unauthorized', 403: 'Forbidden', 404: 'Not Found', 409: 'Conflict',
  422: 'Unprocessable Entity', 429: 'Too Many Requests', 500: 'Internal Server Error', 501: 'Not Implemented',
};

/** Traduce errores de PostgreSQL de reglas de negocio aplicadas en la BD. */
function fromPg(err: { code?: string; message?: string; constraint?: string }): AppError | null {
  const msg = err.message ?? '';
  if (msg.startsWith('unbalanced_entry')) return new AppError(422, 'unbalanced_entry', msg);
  if (msg.startsWith('invalid_state')) return new AppError(409, 'invalid_state', msg);
  if (err.code === '23505') return new AppError(409, 'conflict', `Registro duplicado (${err.constraint ?? 'único'})`);
  if (err.code === '23514' && err.constraint?.includes('stock_levels')) return new AppError(409, 'insufficient_stock', 'Existencias insuficientes');
  if (err.code === '23503') return new AppError(400, 'validation_error', 'Referencia inválida');
  if (err.code === '22003') return new AppError(400, 'validation_error', 'Valor numérico fuera de rango');
  if (err.code === '22P02') return new AppError(400, 'validation_error', 'Identificador inválido');
  return null;
}

export const problemHandler: ErrorRequestHandler = (err, req, res, _next) => {
  let e: AppError;
  if (err instanceof AppError) e = err;
  else if (err instanceof ZodError) e = badRequest('Datos de entrada inválidos', err.flatten());
  else if (err?.type === 'entity.parse.failed') e = badRequest('JSON inválido');
  else e = fromPg(err) ?? new AppError(500, 'internal_error', 'Error interno');
  if (e.status === 500) console.error(`[${req.ctx?.requestId ?? '-'}]`, err);
  res
    .status(e.status)
    .type('application/problem+json')
    .json({
      type: `https://cuadra.local/errors/${e.code}`,
      title: TITLES[e.status] ?? 'Error',
      status: e.status,
      detail: e.message,
      code: e.code,
      requestId: req.ctx?.requestId ?? req.header('x-request-id'),
      ...(e.errors ? { errors: e.errors } : {}),
    });
};
