import { ZodError } from 'zod';
import { env } from '../config/env.js';

export class AppError extends Error {
  constructor(status, message, code = undefined) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function errorHandler(err, req, res, _next) {
  if (err instanceof ZodError) {
    const first = err.errors[0];
    return res.status(400).json({
      error: first?.message || 'Invalid request input',
      details: err.errors.map((e) => ({ path: e.path.join('.'), message: e.message })),
    });
  }

  if (err?.code === 'P2002') {
    return res.status(409).json({
      error: 'A record with this unique value already exists.',
      code: 'CONFLICT',
    });
  }

  if (err?.code === 'P2025') {
    return res.status(404).json({
      error: 'Requested record was not found.',
      code: 'NOT_FOUND',
    });
  }

  const status = err.status || 500;
  if (status >= 500) {
    console.error('[StockGo API Error]', err);
  }

  return res.status(status).json({
    error: status >= 500 && env.nodeEnv === 'production'
      ? 'Internal server error'
      : err.message || 'Unexpected error',
    ...(err.code ? { code: err.code } : {}),
  });
}
