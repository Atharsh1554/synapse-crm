import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

declare module 'express-serve-static-core' {
  interface Request {
    requestId?: string;
  }
}

export function requestLogger(req: Request, res: Response, next: NextFunction): void {
  const incoming = req.header('x-request-id');
  const requestId = incoming && /^[A-Za-z0-9_-]{8,128}$/.test(incoming) ? incoming : randomUUID();
  req.requestId = requestId;
  res.setHeader('x-request-id', requestId);

  // Log req.path only (never req.originalUrl query params such as OAuth code/state)
  console.log(
    JSON.stringify({
      ts: new Date().toISOString(),
      requestId,
      method: req.method,
      path: req.path,
    }),
  );
  next();
}
