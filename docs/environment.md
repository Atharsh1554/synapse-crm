# Environment variables

## Backend (`backend/.env`, never committed)
| Var | Purpose |
|---|---|
| `PORT` | API port (default 4000) |
| `CORS_ORIGIN` | Comma-separated allowed origins |
| `FIREBASE_PROJECT_ID` | Firebase project |
| `GOOGLE_APPLICATION_CREDENTIALS` | Path to service account JSON (local only; use ADC on Cloud Run) |
| `FIRESTORE_EMULATOR_HOST` / `FIREBASE_AUTH_EMULATOR_HOST` | Set for local emulator use |
| `GEMINI_API_KEY`, `OPENAI_API_KEY` | AI providers (Secret Manager in production) |
| `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`, `GOOGLE_OAUTH_REDIRECT_URI` | Gmail/Calendar OAuth |

## Frontend (`frontend/.env`)
`VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_STORAGE_BUCKET`, `VITE_FIREBASE_MESSAGING_SENDER_ID`, `VITE_FIREBASE_APP_ID`, `VITE_APP_CHECK_SITE_KEY`, `VITE_API_BASE_URL`.
Firebase web config values are public identifiers, not secrets. Admin credentials and AI/OAuth secrets must never be in the frontend.
