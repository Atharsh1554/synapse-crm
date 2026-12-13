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
  const app = await getVercelApp();
  return app(req, res);
}
