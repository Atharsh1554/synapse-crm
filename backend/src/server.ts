import { buildApp } from './bootstrap.js';
import { env } from './config/env.js';

async function startServer() {
  const { app, registry, rateLimitHandle } = await buildApp();

  const server = app.listen(env.port, () => {
    console.log(`Synapse backend listening on http://localhost:${env.port}`);
    console.log(`AI providers configured: ${registry.listConfigured().join(', ') || 'none'}`);
    console.log(`Rate limit store: ${rateLimitHandle.isRedisBacked ? 'redis' : 'in-memory'}`);
    console.log(`Firebase App Check enforced: ${process.env.APP_CHECK_ENFORCED === 'true'}`);
  });

  function shutdown(signal: string) {
    console.log(`Received ${signal}, closing HTTP server...`);
    server.close(async () => {
      await rateLimitHandle.close().catch(() => {});
      console.log('HTTP server closed cleanly.');
      process.exit(0);
    });
    setTimeout(() => {
      console.error('Forced shutdown after timeout.');
      process.exit(1);
    }, 10_000).unref();
  }

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

startServer().catch((err) => {
  console.error('Failed to start Synapse backend:', err);
  process.exit(1);
});
