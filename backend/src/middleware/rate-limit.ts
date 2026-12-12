import { createClient } from 'redis';
import { RedisStore, type RedisReply, type SendCommandFn } from 'rate-limit-redis';
import type { Store } from 'express-rate-limit';

export interface RedisRateLimitHandle {
  storeFactory: (prefix: string) => Store | undefined;
  ping: () => Promise<boolean>;
  close: () => Promise<void>;
  isRedisBacked: boolean;
}

export function buildRedisStore(sendCommand: SendCommandFn, prefix: string): Store {
  return new RedisStore({
    sendCommand,
    prefix,
  });
}

/**
 * Initializes a shared Redis-backed rate-limit store when `REDIS_URL` is configured.
 * In Cloud Run staging/production (`REQUIRE_REDIS_RATE_LIMIT=true`), fails fast if
 * `REDIS_URL` is missing so multi-instance rate limits are never silently in-memory.
 */
export async function initRateLimitStore(): Promise<RedisRateLimitHandle> {
  const redisUrl = process.env.REDIS_URL?.trim();
  const required = process.env.REQUIRE_REDIS_RATE_LIMIT === 'true';

  if (!redisUrl) {
    if (required) {
      throw new Error('REDIS_URL is required when REQUIRE_REDIS_RATE_LIMIT=true');
    }
    return {
      storeFactory: () => undefined,
      ping: async () => true,
      close: async () => {},
      isRedisBacked: false,
    };
  }

  const client = createClient({ url: redisUrl });
  client.on('error', (err) => {
    console.error(JSON.stringify({ ts: new Date().toISOString(), level: 'error', component: 'redis-rate-limit', message: err.message }));
  });
  await client.connect();

  const sendCommand: SendCommandFn = (...args: string[]) => client.sendCommand(args) as Promise<RedisReply>;

  return {
    storeFactory: (prefix: string) => buildRedisStore(sendCommand, prefix),
    ping: async () => {
      const pong = await client.ping();
      return pong === 'PONG';
    },
    close: async () => {
      await client.quit();
    },
    isRedisBacked: true,
  };
}
