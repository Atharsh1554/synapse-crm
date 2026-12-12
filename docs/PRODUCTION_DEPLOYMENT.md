# SYNAPSE – Production Deployment Guide

> **Note:** No resources have been deployed during Phase 13. Use this runbook when provisioning Staging and Production environments.

## 1. Architecture Overview
- **Frontend:** React + TypeScript + Vite static bundle hosted on **Firebase Hosting** (`synapse/frontend/dist`).
- **Backend & AI Orchestration:** Node.js + Express + TypeScript container running on **Google Cloud Run** (`synapse/backend/Dockerfile`), listening on `PORT=8080`.
- **Database & Auth:** **Cloud Firestore**, **Firebase Authentication** (Email/Password + Google Sign-In), **Firebase Storage**, **Firebase Cloud Messaging (FCM)**.
- **Background Jobs:** **Firebase Cloud Functions** (`synapse/functions`) triggered by **Cloud Scheduler**.

## 2. Google Cloud & Firebase Console Prerequisites
1. Create separate Firebase/GCP projects for **Staging** and **Production**.
2. Enable **Firebase Authentication** providers: Email/Password and Google Sign-In.
3. Enable **Cloud Firestore** (Native mode) and deploy rules/indexes:
   - `firebase deploy --only firestore:rules,firestore:indexes,storage`
4. Enable **Firebase App Check** (reCAPTCHA Enterprise for Web) and enforce on Auth/Firestore/Storage once verified in Staging.
5. Enable **Google Cloud Secret Manager**, **Cloud Run**, **Artifact Registry**, **Cloud Scheduler**, **Gmail API**, and **Google Calendar API**.
6. Configure the **Google OAuth 2.0 Consent Screen** and OAuth Client ID with exact authorized redirect URI:
   - `https://<cloud-run-backend-domain>/api/integrations/google/callback`

## 3. Secret Manager Setup
Store all backend secrets in **Google Secret Manager** (never in `frontend/.env*` or container images):
- `GEMINI_API_KEY`
- `OPENAI_API_KEY`
- `GOOGLE_OAUTH_CLIENT_ID`
- `GOOGLE_OAUTH_CLIENT_SECRET`
- `INTEGRATION_ENCRYPTION_KEY` (32+ random bytes, e.g., `openssl rand -hex 32`)

Grant the Cloud Run runtime service account `roles/secretmanager.secretAccessor` on these secrets.

## 4. Backend Deployment (Google Cloud Run)
1. Build and push the container from `synapse/backend`:
   - `gcloud builds submit --tag gcr.io/<PROJECT_ID>/synapse-backend:v1`
2. Deploy to Cloud Run with `/health` and `/ready` probes, non-secret env vars, and Secret Manager bindings:
   - `gcloud run deploy synapse-backend --image gcr.io/<PROJECT_ID>/synapse-backend:v1 --region us-central1 --allow-unauthenticated --set-env-vars NODE_ENV=production,CORS_ORIGIN=https://<PROJECT_ID>.web.app,GOOGLE_OAUTH_REDIRECT_URI=https://<BACKEND_URL>/api/integrations/google/callback --set-secrets GEMINI_API_KEY=GEMINI_API_KEY:latest,OPENAI_API_KEY=OPENAI_API_KEY:latest,GOOGLE_OAUTH_CLIENT_ID=GOOGLE_OAUTH_CLIENT_ID:latest,GOOGLE_OAUTH_CLIENT_SECRET=GOOGLE_OAUTH_CLIENT_SECRET:latest,INTEGRATION_ENCRYPTION_KEY=INTEGRATION_ENCRYPTION_KEY:latest`
3. Verify health and readiness endpoints:
   - `GET /health` -> `200 { "status": "ok" }`
   - `GET /ready` -> `200 { "status": "ready" }` (confirms Firestore connectivity)

## 5. Frontend Deployment (Firebase Hosting)
1. Copy `synapse/frontend/.env.production.example` to `synapse/frontend/.env.production` and populate `VITE_API_URL` and Firebase Web config.
2. Build: `npm --prefix synapse/frontend run build`
3. Deploy: `firebase deploy --only hosting`

## 6. Cloud Functions Deployment
1. Build: `npm --prefix synapse/functions run build`
2. Deploy: `firebase deploy --only functions`

## 7. Rollback Procedure
- **Cloud Run:** Route 100% traffic back to the previous healthy revision via `gcloud run services update-traffic synapse-backend --to-revisions <PREVIOUS_REVISION>=100`.
- **Firebase Hosting:** Use Firebase Console -> Hosting -> Release History -> **Rollback** to the previous release.
- **Firestore Rules/Functions:** Re-deploy the last known good Git tag; never drop Firestore collections during rollback.
