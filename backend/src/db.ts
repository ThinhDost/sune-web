import pg, { type PoolClient } from 'pg';
import type { Config } from './config.js';
export function createPool(config: Config) {
  return new pg.Pool({ connectionString: config.databaseUrl, ssl: config.databaseTls ? { rejectUnauthorized: true } : false, max: 10,
    connectionTimeoutMillis: 5000, idleTimeoutMillis: 30000, statement_timeout: 5000, application_name: 'sune-api' });
}
export async function transaction<T>(pool: pg.Pool, run: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try { await client.query('BEGIN'); const result = await run(client); await client.query('COMMIT'); return result; }
  catch (error) { await client.query('ROLLBACK'); throw error; }
  finally { client.release(); }
}
