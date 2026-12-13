# SYNAPSE – ₹0/month Free-Tier Development Cost Audit

## 1. Environment Topology
- **Frontend**: Local Vite dev server (`http://localhost:5173`) or Firebase Hosting Spark (`https://synapse-crm-staging.web.app`).
- **Backend**: Local Node.js + Express (`http://localhost:4000`) with `FREE_TIER_MODE=true`, connecting to `synapse-crm-staging` via local ADC.
- **Database & Auth**: Firebase Spark (`synapse-crm-staging`, no billing account linked).
- **AI**: Google Gemini Free Tier (`gemini-2.5-flash`, `OPENAI_API_KEY` omitted and `OpenAiProvider` disabled when `FREE_TIER_MODE=true`).
- **Background Jobs (`synapse/functions`)**: **Not deployed** to Firebase (Spark cannot deploy Cloud Functions / Cloud Scheduler). No background job silently requires a paid service.

## 2. Service-by-Service Cost & Risk Audit

| Service | Status in Free-Tier Setup | Free-Tier Limitation | Charge Risk |
| --- | --- | --- | --- |
| **Firebase Auth** (`synapse-crm-staging`) | Active (Email/Password & Google Sign-In) | Up to 50,000 MAU on Spark | **₹0** — No billing account is linked to `synapse-crm-staging`, so overage cannot be billed. |
| **Cloud Firestore** (`(default)`, `nam5`) | Active (`freeTier: true`) | 50K reads/day, 20K writes/day, 20K deletes/day, 1 GiB storage | **₹0** — Hard-capped on Spark; operations return quota error rather than billing. |
| **Firebase Hosting** | Ready (`frontend/dist`) | 10 GB storage, 360 MB/day transfer | **₹0** — Hard-capped on Spark; Cloud Run/Functions rewrites are not used. |
| **Local Node.js / Express** | Running locally (`localhost:4000`) | Runs on your workstation | **₹0** — No Cloud Run, Render, or external compute provisioned. |
| **In-Memory Rate Limiter** | Active (`REQUIRE_REDIS_RATE_LIMIT=false`) | Single-process only (resets on restart) | **₹0** — No Memorystore Redis provisioned. |
| **Google Gemini API** | Optional (`gemini-2.5-flash` only) | Google AI Studio Free Tier RPM/RPD & TPM caps (typically ~10–15 RPM) | **₹0 ONLY if the API key belongs to a GCP/AI Studio project with NO billing account.** If created on a billed project, token usage is billed pay-as-you-go. |
| **OpenAI API** | **Disabled** (`FREE_TIER_MODE=true`) | Not registered in `ProviderRegistry` | **₹0** — Never called in free-tier mode. |
| **Gmail & Google Calendar OAuth** | Optional (disabled when credentials blank) | Free API quotas in OAuth Testing mode (up to 100 test users) | **₹0** — Standard Gmail/Calendar APIs have no per-call fee within daily quotas. |
| **Cloud Run / Cloud Functions / Cloud Scheduler / Memorystore / Secret Manager** | **Not provisioned / Not deployed** | Requires Blaze billing | **₹0** — Not enabled or deployed. |
| **Firebase Storage** | **Not provisioned** | Default bucket requires Blaze on new projects | **₹0** — `storage.rules` denies all and no bucket is provisioned. |
