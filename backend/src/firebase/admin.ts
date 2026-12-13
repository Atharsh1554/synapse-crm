import { getApps, initializeApp, applicationDefault, cert, type App, type ServiceAccount } from 'firebase-admin/app';
import { getAppCheck } from 'firebase-admin/app-check';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import type { AppCheckVerifier } from '../middleware/appcheck.middleware.js';

let app: App | undefined;

function parseServiceAccount(raw: string): ServiceAccount & { project_id?: string; private_key?: string } {
  let trimmed = raw.trim();
  if ((trimmed.startsWith("'") && trimmed.endsWith("'")) || (trimmed.startsWith('"') && trimmed.endsWith('"'))) {
    trimmed = trimmed.slice(1, -1).trim();
  }
  if (!trimmed.startsWith('{')) {
    trimmed = Buffer.from(trimmed, 'base64').toString('utf8').trim();
  }
  const parsed = JSON.parse(trimmed) as ServiceAccount & { project_id?: string; private_key?: string };
  if (typeof parsed.private_key === 'string') {
    parsed.private_key = parsed.private_key.replace(/\\n/g, '\n');
  }
  return parsed;
}

/** Uses FIREBASE_SERVICE_ACCOUNT_JSON when set (e.g. Vercel/DigitalOcean), else Application Default Credentials. */
export function getFirebaseApp(): App {
  if (app) return app;
  const existing = getApps()[0];
  if (existing) return (app = existing);

  const inlineJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim();
  if (inlineJson) {
    const parsed = parseServiceAccount(inlineJson);
    const projectId = process.env.FIREBASE_PROJECT_ID || parsed.project_id;
    if (!projectId) throw new Error('FIREBASE_PROJECT_ID is required');
    return (app = initializeApp({ projectId, credential: cert(parsed) }));
  }

  const projectId = process.env.FIREBASE_PROJECT_ID;
  if (!projectId) throw new Error('FIREBASE_PROJECT_ID is required');
  return (app = initializeApp({ projectId, credential: applicationDefault() }));
}

export const adminAuth = () => getAuth(getFirebaseApp());
export const adminDb = () => getFirestore(getFirebaseApp());

export class FirebaseAppCheckVerifier implements AppCheckVerifier {
  async verifyToken(token: string): Promise<{ appId: string }> {
    const decoded = await getAppCheck(getFirebaseApp()).verifyToken(token);
    return { appId: decoded.appId };
  }
}
