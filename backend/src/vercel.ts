import type { Express } from 'express';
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
