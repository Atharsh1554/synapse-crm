/**
 * Centralized runtime secret & configuration contract for Cloud Run + Secret Manager.
 *
 * In Cloud Run staging/production deployments, secrets are mounted as environment variables
 * via `--set-secrets` from Google Secret Manager (never baked into container images
 * or committed to Git).
 */

export interface RuntimeSecretsReport {
  hasGeminiApiKey: boolean;
  hasOpenAiApiKey: boolean;
  hasGoogleOAuth: boolean;
  hasIntegrationEncryptionKey: boolean;
  hasRedisUrl: boolean;
  appCheckEnforced: boolean;
  requireRedisRateLimit: boolean;
  warnings: string[];
}

export function validateProductionSecrets(): RuntimeSecretsReport {
  const isProd = process.env.NODE_ENV === 'production';
  const warnings: string[] = [];

  const hasGeminiApiKey = Boolean(process.env.GEMINI_API_KEY?.trim());
  const hasOpenAiApiKey = Boolean(process.env.OPENAI_API_KEY?.trim());
  const hasGoogleOAuth = Boolean(
    process.env.GOOGLE_OAUTH_CLIENT_ID?.trim() &&
      process.env.GOOGLE_OAUTH_CLIENT_SECRET?.trim() &&
      process.env.GOOGLE_OAUTH_REDIRECT_URI?.trim(),
  );
  const encKey = process.env.INTEGRATION_ENCRYPTION_KEY?.trim() ?? '';
  const hasIntegrationEncryptionKey = encKey.length >= 32;
  const hasRedisUrl = Boolean(process.env.REDIS_URL?.trim());
  const appCheckEnforced = process.env.APP_CHECK_ENFORCED === 'true';
  const requireRedisRateLimit = process.env.REQUIRE_REDIS_RATE_LIMIT === 'true';

  if (!hasGeminiApiKey && !hasOpenAiApiKey) {
    warnings.push('No AI provider keys configured (GEMINI_API_KEY / OPENAI_API_KEY).');
  }
  if (!hasIntegrationEncryptionKey) {
    warnings.push('INTEGRATION_ENCRYPTION_KEY is missing or shorter than 32 characters; OAuth and FCM token encryption disabled/weak.');
  }
  if (isProd && !process.env.CORS_ORIGIN?.trim()) {
    warnings.push('CORS_ORIGIN is not explicitly set for production.');
  }
  if (isProd && !hasGoogleOAuth) {
    warnings.push('Google OAuth credentials are incomplete; Gmail/Calendar integrations will remain disabled.');
  }
  if (isProd && !hasRedisUrl) {
    warnings.push('REDIS_URL is not configured; Cloud Run rate limiting will fall back to per-instance memory unless REQUIRE_REDIS_RATE_LIMIT=true.');
  }
  if (isProd && !appCheckEnforced) {
    warnings.push('APP_CHECK_ENFORCED is not true; API requests without X-Firebase-AppCheck will be allowed.');
  }

  return {
    hasGeminiApiKey,
    hasOpenAiApiKey,
    hasGoogleOAuth,
    hasIntegrationEncryptionKey,
    hasRedisUrl,
    appCheckEnforced,
    requireRedisRateLimit,
    warnings,
  };
}
