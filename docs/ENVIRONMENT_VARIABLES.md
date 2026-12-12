# SYNAPSE – Environment Variables Reference

## 1. Backend (`synapse/backend`)
Secrets **must** live in Google Secret Manager in production and `.env` (gitignored) locally.

| Variable | Required | Secret Manager | Description |
| --- | --- | --- | --- |
| `PORT` | Yes (default `4000`, Cloud Run `8080`) | No | HTTP listen port. |
| `NODE_ENV` | Yes (`production`) | No | Runtime environment (`development` / `production`). |
| `CORS_ORIGIN` | Yes | No | Comma-separated allowed frontend origins (e.g. `https://app.example.com`). |
| `FIREBASE_PROJECT_ID` | Optional on GCP | No | Explicit Firebase project ID (auto-detected on Cloud Run via ADC). |
| `GEMINI_API_KEY` | Recommended | Yes | Google Gemini API key for primary/fallback AI routing. |
| `OPENAI_API_KEY` | Recommended | Yes | OpenAI API key for primary/fallback AI routing. |
| `GOOGLE_OAUTH_CLIENT_ID` | For Gmail/Calendar | Yes | Google Cloud OAuth 2.0 Web Client ID. |
| `GOOGLE_OAUTH_CLIENT_SECRET` | For Gmail/Calendar | Yes | Google Cloud OAuth 2.0 Web Client Secret. |
| `GOOGLE_OAUTH_REDIRECT_URI` | For Gmail/Calendar | No | Exact callback URL (`https://<backend>/api/integrations/google/callback`). |
| `INTEGRATION_ENCRYPTION_KEY` | **Yes (32+ chars)** | Yes | AES-256-GCM key used to encrypt Google OAuth refresh tokens and FCM device tokens at rest. |
| `DATABASE_URL` | Legacy only | No | Preserved PostgreSQL connection string; unused by active Firestore routes. |

## 2. Frontend (`synapse/frontend`)
All `VITE_*` variables are embedded in the public browser bundle. **Never place API keys, OAuth secrets, or service-account JSON here.**

| Variable | Required | Description |
| --- | --- | --- |
| `VITE_API_URL` | Yes | Public HTTPS URL of the Cloud Run backend. |
| `VITE_FIREBASE_API_KEY` | Yes | Firebase Web App API key (public identifier). |
| `VITE_FIREBASE_AUTH_DOMAIN` | Yes | Firebase Auth domain (`<project>.firebaseapp.com`). |
| `VITE_FIREBASE_PROJECT_ID` | Yes | Firebase project ID. |
| `VITE_FIREBASE_STORAGE_BUCKET` | Yes | Firebase Storage bucket. |
| `VITE_FIREBASE_MESSAGING_SENDER_ID` | Yes | FCM sender ID. |
| `VITE_FIREBASE_APP_ID` | Yes | Firebase Web App ID. |
| `VITE_FIREBASE_VAPID_KEY` | For Web Push | Public VAPID key for browser FCM registration. |
