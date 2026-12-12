import { Pool } from 'pg';
import { env } from './env.js';

export const db = new Pool({
  connectionString: env.databaseUrl,
});

db.on('error', (err) => {
  console.error('Unexpected PostgreSQL pool error:', err);
});
