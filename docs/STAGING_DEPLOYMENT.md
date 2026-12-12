# SYNAPSE – Staging Deployment & Live Integration Runbook

> **Deployment Safety:** Only deploy to the isolated `staging` project (`synapse-crm-staging`). Never target a production project from staging configs.

## 1. Prerequisites (Interactive Auth Required)
Before executing any deployment command, authenticate locally:
1. `firebase login`
2. `gcloud auth login`
3. `gcloud config set project synapse-crm-staging`
4. `cp .firebaserc.staging.example .firebaserc` and `firebase use staging`

## 2. Provision Staging Infrastructure
1. Enable GCP APIs:
   - `gcloud services enable run.googleapis.com cloudbuild.googleapis.com secretmanager.googleapis.com redis.googleapis.com cloudscheduler.googleapis.com gmail.googleapis.com calendar-json.googleapis.com`
2. Provision a Memorystore Redis instance (or VPC-accessible Redis) and store its connection string in Secret Manager as `REDIS_URL`.
3. Create Secret Manager secrets (staging values only):
   - `GEMINI_API_KEY`
   - `OPENAI_API_KEY`
   - `GOOGLE_OAUTH_CLIENT_ID`
   - `GOOGLE_OAUTH_CLIENT_SECRET`
   - `INTEGRATION_ENCRYPTION_KEY` (`openssl rand -hex 32`)
   - `REDIS_URL`
4. Configure Firebase Console (`synapse-crm-staging`):
   - Enable Email/Password and Google Sign-In in Authentication.
   - Enable Firestore (Native mode) and Firebase Storage.
   - Enable Firebase App Check (reCAPTCHA Enterprise) and register the staging Web App.
   - Generate Web Push VAPID key in Cloud Messaging settings.

## 3. Deploy Staging Components
1. **Rules & Indexes:**
   - `firebase deploy --only firestore:rules,firestore:indexes,storage --project staging`
2. **Backend (Cloud Run):**
   - Build image from `synapse/backend`: `gcloud builds submit --tag gcr.io/synapse-crm-staging/synapse-backend:staging`
   - Deploy with `--set-env-vars` (`NODE_ENV=production,FIREBASE_PROJECT_ID=synapse-crm-staging,APP_CHECK_ENFORCED=true,REQUIRE_REDIS_RATE_LIMIT=true,CORS_ORIGIN=https://synapse-crm-staging.web.app,GOOGLE_OAUTH_REDIRECT_URI=https://<STAGING_BACKEND>/api/integrations/google/callback`) and `--set-secrets` for all 6 Secret Manager keys.
3. **Cloud Functions & Cloud Scheduler:**
   - `npm --prefix synapse/functions run build`
   - `firebase deploy --only functions --project staging`
4. **Frontend (Firebase Hosting):**
   - Copy `synapse/frontend/.env.staging.example` to `synapse/frontend/.env.staging` with staging Firebase Web config & `VITE_API_BASE_URL`.
   - `npm --prefix synapse/frontend run build`
   - `firebase deploy --only hosting --project staging`

## 4. Rollback Procedure
- **Cloud Run:** `gcloud run services update-traffic synapse-backend-staging --to-revisions <PREV_REVISION>=100`
- **Firebase Hosting:** Firebase Console -> Hosting -> Rollback to previous staging release.
- **Functions / Rules:** Re-deploy from the previous verified Git commit.
