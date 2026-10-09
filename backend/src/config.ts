import { randomBytes } from 'node:crypto';

export type Config = {
  mode: 'development' | 'test' | 'production'; host: string; port: number; origin: string;
  databaseUrl: string; databaseTls: boolean; fixtures: boolean; devLogin: boolean;
  cursorKey: Buffer; flowKey: Buffer;
  oidc?: { issuer: string; clientId: string; clientSecret: string };
  discord?: { clientId: string; clientSecret: string };
};
export const isLoopback = (host: string) => ['127.0.0.1', 'localhost', '::1', '[::1]'].includes(host);
function key(env: NodeJS.ProcessEnv, name: string, required: boolean): Buffer {
  const value = env[name];
  if (!value) { if (required) throw new Error(`${name} is required`); return randomBytes(32); }
  const bytes = Buffer.from(value, 'base64');
  if (bytes.length !== 32 || bytes.toString('base64') !== value) throw new Error(`${name} must be 32 bytes encoded as base64`);
  return bytes;
}
export function readConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const mode = env.NODE_ENV ?? 'development';
  if (!['development', 'test', 'production'].includes(mode)) throw new Error('Invalid NODE_ENV');
  const host = env.HOST ?? '127.0.0.1'; const port = Number(env.PORT ?? 4300);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid PORT');
  const url = new URL(env.PUBLIC_ORIGIN ?? `http://127.0.0.1:${port}`);
  if (url.username || url.password || url.search || url.hash || url.pathname !== '/') throw new Error('PUBLIC_ORIGIN must be an origin');
  if (url.protocol !== 'https:' && !(mode !== 'production' && url.protocol === 'http:' && isLoopback(url.hostname))) throw new Error('PUBLIC_ORIGIN requires HTTPS');
  const databaseUrl = env.DATABASE_URL;
  if (!databaseUrl) throw new Error('DATABASE_URL is required');
  const db = new URL(databaseUrl);
  if (!['postgres:', 'postgresql:'].includes(db.protocol) || db.search || db.hash) throw new Error('Invalid DATABASE_URL; configure TLS separately');
  const databaseTls = env.DATABASE_TLS === 'true';
  if (!databaseTls && !isLoopback(db.hostname)) throw new Error('Remote PostgreSQL requires verified TLS');
  const fixtures = env.ALLOW_FIXTURES === 'true'; const devLogin = env.DEV_LOGIN === 'true';
  if ((fixtures || devLogin) && (mode === 'production' || !isLoopback(host) || !isLoopback(url.hostname))) throw new Error('Fixtures/dev login require a local development environment');
  if (devLogin && !fixtures) throw new Error('Dev login requires explicit fixtures');
  const configured = [env.OIDC_ISSUER, env.OIDC_CLIENT_ID, env.OIDC_CLIENT_SECRET].filter(Boolean);
  if (configured.length && configured.length !== 3) throw new Error('All OIDC settings must be configured together');
  const oidc = configured.length ? { issuer: env.OIDC_ISSUER!, clientId: env.OIDC_CLIENT_ID!, clientSecret: env.OIDC_CLIENT_SECRET! } : undefined;
  if (oidc) {
    const issuer = new URL(oidc.issuer);
    if (issuer.protocol !== 'https:' || issuer.username || issuer.password || issuer.search || issuer.hash) throw new Error('OIDC issuer requires a trusted HTTPS URL');
  }
  const discordSettings = [env.DISCORD_CLIENT_ID, env.DISCORD_CLIENT_SECRET].filter(Boolean);
  if (discordSettings.length && discordSettings.length !== 2) throw new Error('Both Discord settings must be configured together');
  const discord = discordSettings.length ? { clientId: env.DISCORD_CLIENT_ID!, clientSecret: env.DISCORD_CLIENT_SECRET! } : undefined;
  if (discord && (!/^[1-9][0-9]{16,19}$/.test(discord.clientId) || BigInt(discord.clientId) > 18446744073709551615n || !discord.clientSecret.trim())) throw new Error('Invalid Discord settings');
  if (discord && oidc) throw new Error('Choose direct Discord or managed OIDC, not both');
  return {
    mode: mode as Config['mode'], host, port, origin: url.origin, databaseUrl, databaseTls, fixtures, devLogin,
    cursorKey: key(env, 'CURSOR_SIGNING_KEY', mode === 'production'),
    flowKey: key(env, 'OIDC_FLOW_KEY', mode === 'production' && !!(oidc || discord)),
    ...(oidc ? { oidc } : {}), ...(discord ? { discord } : {})
  };
}
