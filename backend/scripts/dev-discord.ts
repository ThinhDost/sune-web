import { LocalPostgres } from './local-postgres.js';
import { mkdtemp, mkdir, readFile } from 'node:fs/promises';
import { parseEnv } from 'node:util';
import { resolve, join } from 'node:path';
import { createServer } from 'node:net';
import { randomBytes } from 'node:crypto';
import { readConfig } from '../src/config.js';
import { createPool } from '../src/db.js';
import { migrate } from '../src/migrate.js';
import { buildApp } from '../src/app.js';

async function main() {
  if (process.env.NODE_ENV === 'production') throw new Error('Local sign-in cannot run in production');
  // Read only the private Discord settings, never Neon/.env or a shell DATABASE_URL.
  const values = parseEnv(await readFile(new URL('../../.env.discord', import.meta.url), 'utf8'));
  const password = randomBytes(24).toString('hex');
  const socket = createServer();
  await new Promise<void>(done => socket.listen(0, '127.0.0.1', done));
  const address = socket.address();
  if (!address || typeof address === 'string') throw new Error('No local port available');
  await new Promise<void>((done, reject) => socket.close(error => error ? reject(error) : done()));
  const port = address.port;
  const config = readConfig({ NODE_ENV: 'development', HOST: '127.0.0.1', PORT: '4300', PUBLIC_ORIGIN: 'http://127.0.0.1:4300',
    DATABASE_URL: `postgresql://sune_discord:${password}@127.0.0.1:${port}/sune_discord`,
    DISCORD_CLIENT_ID: values.DISCORD_CLIENT_ID, DISCORD_CLIENT_SECRET: values.DISCORD_CLIENT_SECRET });
  if (!config.discord) throw new Error('Discord settings are missing');
  const localDir = resolve('.local'); await mkdir(localDir, { recursive: true });
  const databaseDir = await mkdtemp(join(localDir, 'discord-pg-'));
  const cluster = new LocalPostgres({ databaseDir, port, user: 'sune_discord', password, persistent: true, createPostgresUser: false,
    authMethod: 'scram-sha-256', postgresFlags: ['-h', '127.0.0.1'], initdbFlags: ['--encoding=UTF8', '--locale=C'], onLog: () => {}, onError: () => {} });
  let pool: ReturnType<typeof createPool> | undefined, app: Awaited<ReturnType<typeof buildApp>> | undefined;
  let stopping = false;
  const stop = async () => { if (stopping) return; stopping = true; if (app) await app.close(); if (pool) await pool.end(); await cluster.stop(); };
  process.once('SIGINT', () => { void stop(); }); process.once('SIGTERM', () => { void stop(); });
  try {
    await cluster.initialise(); await cluster.start(); await cluster.createDatabase('sune_discord');
    pool = createPool(config); pool.on('error', () => {}); await migrate(pool);
    app = await buildApp(pool, config, { logging: true }); await app.listen({ host: config.host, port: config.port });
    console.log('Discord Portal Redirect: http://127.0.0.1:4300/auth/callback');
    console.log('Open locally: http://127.0.0.1:4300/auth/login?returnTo=%2Fapi%2Fv1%2Fsession');
    console.log('Fresh local database, no fixtures/dev-login. Real Discord is contacted only when you sign in. Neon, Minecraft and frontend are unchanged. Ctrl+C stops this run.');
  } catch { await stop(); throw new Error('Local Discord API could not start'); }
}
main().catch(() => {
  console.error('Check private .env.discord, Discord Portal redirect, Node 24 and available port 4300. Secret details are omitted. No Neon or Minecraft connection was used.');
  process.exitCode = 1;
});
