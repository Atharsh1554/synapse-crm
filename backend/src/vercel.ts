import type { Express, Request, Response } from 'express';
import { buildApp } from './bootstrap.js';

let cachedAppPromise: Promise<Express> | null = null;

export function getVercelApp(): Promise<Express> {
  if (!cachedAppPromise) {
    cachedAppPromise = buildApp()
      .then((res) => res.app)
      .catch((err) => {
        cachedAppPromise = null;
        throw err;
      });
  }
  return cachedAppPromise;
}

export default async function handler(req: Request, res: Response) {
  try {
    const app = await getVercelApp();
    return app(req, res);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Serverless initialization failed';
    console.error('[vercel-handler] startup error:', err);
    return res.status(500).json({ error: 'StartupError', message });
  }
}
