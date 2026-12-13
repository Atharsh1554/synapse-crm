import { initializeApp, type FirebaseApp } from 'firebase/app';
import { getToken, initializeAppCheck, ReCaptchaEnterpriseProvider, type AppCheck } from 'firebase/app-check';
import { getAuth, type Auth } from 'firebase/auth';

const cfg = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY as string | undefined,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN as string | undefined,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID as string | undefined,
  appId: import.meta.env.VITE_FIREBASE_APP_ID as string | undefined,
};

export const firebaseConfigured = Boolean(cfg.apiKey && cfg.authDomain && cfg.projectId && cfg.appId);

let app: FirebaseApp | undefined;
let auth: Auth | undefined;
let appCheck: AppCheck | undefined;

if (firebaseConfigured) {
  app = initializeApp(cfg);
  auth = getAuth(app);
  const siteKey = import.meta.env.VITE_FIREBASE_RECAPTCHA_SITE_KEY as string | undefined;
  if (siteKey) {
    appCheck = initializeAppCheck(app, {
      provider: new ReCaptchaEnterpriseProvider(siteKey),
      isTokenAutoRefreshEnabled: true,
    });
  }
}

export function getFirebaseAuth(): Auth {
  if (!auth) throw new Error('Firebase is not configured. Set the VITE_FIREBASE_* variables (see docs/environment.md).');
  return auth;
}

export async function getAppCheckTokenHeader(): Promise<string | undefined> {
  if (!appCheck) return undefined;
  try {
    const res = await getToken(appCheck, false);
    return res.token;
  } catch {
    return undefined;
  }
}
