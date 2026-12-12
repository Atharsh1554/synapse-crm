import { getApps, initializeApp, applicationDefault, type App } from 'firebase-admin/app';
import { getAppCheck } from 'firebase-admin/app-check';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import type { AppCheckVerifier } from '../middleware/appcheck.middleware.js';

let app: App | undefined;

/** Uses Application Default Credentials (Cloud Run, or GOOGLE_APPLICATION_CREDENTIALS locally). No key files in code. */
export function getFirebaseApp(): App {
  if (app) return app;
  const existing = getApps()[0];
  if (existing) return (app = existing);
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
