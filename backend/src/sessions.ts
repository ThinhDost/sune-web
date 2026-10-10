import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import type { FastifyRequest, FastifyReply } from 'fastify';
import type { Config } from './config.js';
import { ApiError, hash, token, equal } from './security.js';
import { transaction } from './db.js';
export type Principal = { userId: string; displayName: string; csrfToken: string; expiresAt: Date };
declare module 'fastify' { interface FastifyRequest { principal: Principal | null } }
export const cookieName = (config: Config) => config.origin.startsWith('https:') ? '__Host-sune_session' : 'sune_session';
export function sessionCookie(config: Config) { return { httpOnly: true, secure: config.origin.startsWith('https:'), sameSite: 'lax' as const, path: '/', maxAge: 60 * 60 * 8 }; }
export async function issueSession(pool: pg.Pool | pg.PoolClient, userId: string) {
  const raw = token(), csrf = token();
  await pool.query('INSERT INTO sessions(token_hash,user_id,csrf_token,expires_at) VALUES($1,$2,$3,now()+interval \'8 hours\')', [hash(raw),userId,csrf]);
  return raw;
}
export async function finishSignIn(pool: pg.Pool, identity: { issuer: string; subject: string; displayName: string }, previous?: string) {
  return transaction(pool, async client => {
    const id = await resolveIdentity(client, identity.issuer, identity.subject, identity.displayName);
    const raw = await issueSession(client, id);
    if (previous && /^[A-Za-z0-9_-]{43}$/.test(previous)) await client.query('UPDATE sessions SET revoked_at=now() WHERE token_hash=$1', [hash(previous)]);
    return raw;
  });
}
export async function sessionPrincipal(pool:pg.Pool,raw:string|undefined):Promise<Principal> {
  if (!raw || !/^[A-Za-z0-9_-]{43}$/.test(raw)) throw new ApiError(401,'AUTH_REQUIRED','Sign in to continue');
  const result = await pool.query('SELECT u.id,u.display_name,s.csrf_token,s.expires_at FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=$1 AND s.revoked_at IS NULL AND s.expires_at>now()', [hash(raw)]);
  const row = result.rows[0]; if (!row) throw new ApiError(401,'AUTH_REQUIRED','Sign in to continue');
  return { userId: row.id, displayName: row.display_name, csrfToken: row.csrf_token, expiresAt: row.expires_at };
}
export async function authenticate(pool: pg.Pool, config: Config, request: FastifyRequest) {
  request.principal=await sessionPrincipal(pool,request.cookies[cookieName(config)]);
}
export function csrf(config: Config, request: FastifyRequest) {
  const origin = request.headers.origin; const value = request.headers['x-csrf-token'];
  if (origin !== config.origin || typeof value !== 'string' || !request.principal || !equal(value, request.principal.csrfToken)) throw new ApiError(403,'CSRF_REJECTED','Refresh your session before making changes');
}
export async function localLogin(pool: pg.Pool, config: Config, request: FastifyRequest, reply: FastifyReply) {
  if (!config.devLogin) throw new ApiError(404,'NOT_FOUND','Resource not found');
  if (!['127.0.0.1','::1','::ffff:127.0.0.1'].includes(request.ip) || request.headers.origin !== config.origin) throw new ApiError(403,'LOCAL_ONLY','Local development only');
  const user = await pool.query("SELECT user_id FROM identities WHERE issuer='urn:sune:fixture' AND subject='owner-a'");
  if (!user.rows[0]) throw new ApiError(409,'FIXTURES_NOT_SEEDED','Seed local fixtures first');
  const raw = await issueSession(pool, user.rows[0].user_id);
  reply.setCookie(cookieName(config),raw,sessionCookie(config)); return { data: { environment: 'fixture' }, meta: { requestId: request.id } };
}
export async function resolveIdentity(client: pg.PoolClient, issuer: string, subject: string, displayName: string) {
  // The identity's unique constraint elects the winning first login.
  // A savepoint removes the losing candidate user without aborting the caller's transaction.
  const existing = await client.query('SELECT user_id FROM identities WHERE issuer=$1 AND subject=$2',[issuer,subject]);
  if (existing.rows[0]) return existing.rows[0].user_id as string;
  await client.query('SAVEPOINT identity_candidate');
  const id = randomUUID(); await client.query('INSERT INTO users(id,display_name) VALUES($1,$2)',[id,displayName]);
  const created = await client.query('INSERT INTO identities(issuer,subject,user_id) VALUES($1,$2,$3) ON CONFLICT (issuer,subject) DO NOTHING RETURNING user_id',[issuer,subject,id]);
  if (created.rows[0]) { await client.query('RELEASE SAVEPOINT identity_candidate'); return id; }
  await client.query('ROLLBACK TO SAVEPOINT identity_candidate');
  await client.query('RELEASE SAVEPOINT identity_candidate');
  const winner = await client.query('SELECT user_id FROM identities WHERE issuer=$1 AND subject=$2',[issuer,subject]);
  if (!winner.rows[0]) throw new ApiError(503,'IDENTITY_RETRY','Sign in again to continue');
  return winner.rows[0].user_id as string;
}
