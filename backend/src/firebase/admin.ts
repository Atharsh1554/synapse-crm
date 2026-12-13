import { getApps, initializeApp, applicationDefault, cert, type App, type ServiceAccount } from 'firebase-admin/app';
import { getAppCheck } from 'firebase-admin/app-check';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import type { AppCheckVerifier } from '../middleware/appcheck.middleware.js';

let app: App | undefined;

function resolveCredential() {
  const inlineJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim();
  if (inlineJson) {
    const parsed = JSON.parse(inlineJson) as ServiceAccount;
    return cert(parsed);
  }
  return applicationDefault();
}

/** Uses FIREBASE_SERVICE_ACCOUNT_JSON when set (e.g. DigitalOcean/Render), else Application Default Credentials. */
export function getFirebaseApp(): App {
  if (app) return app;
  const existing = getApps()[0];
  if (existing) return (app = existing);
  const projectId = process.env.FIREBASE_PROJECT_ID;
  if (!projectId) throw new Error('FIREBASE_PROJECT_ID is required');
  return (app = initializeApp({ projectId, credential: resolveCredential() }));
}

export const adminAuth = () => getAuth(getFirebaseApp());
export const adminDb = () => getFirestore(getFirebaseApp());

export class FirebaseAppCheckVerifier implements AppCheckVerifier {
  async verifyToken(token: string): Promise<{ appId: string }> {
    const decoded = await getAppCheck(getFirebaseApp()).verifyToken(token);
    return { appId: decoded.appId };
  }
}
