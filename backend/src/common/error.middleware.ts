import type { NextFunction, Request, Response } from 'express';
import { HttpError } from './errors.js';

export function errorHandler(err: Error, _req: Request, res: Response, _next: NextFunction): void {
  if (err instanceof HttpError) {
    res.status(err.status).json({
      error: err.code,
      message: err.message,
      ...(err as { issues?: unknown }).issues ? { issues: (err as { issues?: unknown }).issues } : {},
    });
    return;
  }
  // Never leak internals for unexpected errors.
  console.error('[Unhandled error]', err);
  res.status(500).json({ error: 'internal_error', message: 'Internal server error' });
}
