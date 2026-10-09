import * as oauth from 'openid-client';
import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import type { Config } from './config.js';
import { ApiError, hash, token, seal, unseal, localReturnTo } from './security.js';
import { finishSignIn, cookieName, sessionCookie } from './sessions.js';
import { loginSchema, callbackSchema, authRateLimit } from './auth-contract.js';

export const discordIssuer = 'https://discord.com';
const authorizationEndpoint = discordIssuer + '/oauth2/authorize';
const tokenEndpoint = discordIssuer + '/api/v10/oauth2/token';
const userEndpoint = discordIssuer + '/api/v10/users/@me';
const maxResponseBytes = 16384;
export type AuthFetch = (url: string, init: RequestInit) => Promise<Response>;
const callbackInvalid = () => new ApiError(400, 'AUTH_CALLBACK_INVALID', 'Sign-in could not be verified; start again');
const providerUnavailable = () => new ApiError(503, 'AUTH_PROVIDER_UNAVAILABLE', 'Discord sign-in is temporarily unavailable; start again later');

// Fixed endpoints, no redirects/retries, verified HTTPS, and bounded JSON bodies.
async function boundedFetch(url: string, init: RequestInit, transport: AuthFetch): Promise<Response> {
  if (![tokenEndpoint, userEndpoint].includes(url)) throw providerUnavailable();
  const timeout = AbortSignal.timeout(8000);
  const signal = init.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
  try {
    const response = await transport(url, { ...init, redirect: 'error', signal, cache: 'no-store' });
    if (!response.ok) {
      await response.body?.cancel();
      if ([400, 401, 403].includes(response.status)) throw callbackInvalid();
      throw providerUnavailable();
    }
    const contentType = response.headers.get('content-type') ?? '';
    if (!/^application\/(?:[a-z0-9.+-]+\+)?json\b/i.test(contentType) || Number(response.headers.get('content-length')) > maxResponseBytes || !response.body) {
      await response.body?.cancel(); throw providerUnavailable();
    }
    const reader = response.body.getReader(), chunks: Uint8Array[] = [];
    let length = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        length += value.byteLength;
        if (length > maxResponseBytes) throw providerUnavailable();
        chunks.push(value);
      }
    } finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
    const body = new Uint8Array(length);
    let offset = 0;
    for (const chunk of chunks) { body.set(chunk, offset); offset += chunk.byteLength; }
    return new Response(body, { status: response.status, headers: { 'content-type': contentType } });
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw providerUnavailable();
  }
}

export function discordIdentity(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw callbackInvalid();
  const user = value as Record<string, unknown>;
  if (typeof user.id !== 'string' || !/^[1-9][0-9]{16,19}$/.test(user.id) || BigInt(user.id) > 18446744073709551615n ||
      typeof user.username !== 'string' || !user.username.trim() || user.username.length > 100 ||
      (user.global_name !== undefined && user.global_name !== null && typeof user.global_name !== 'string') || user.bot === true || user.system === true) throw callbackInvalid();
  const name = typeof user.global_name === 'string' && user.global_name.trim() ? user.global_name : user.username;
  const displayName = Array.from(name.normalize('NFC').replace(/[\u0000-\u001f\u007f]/g, '').trim()).slice(0, 100).join('');
  return { issuer: discordIssuer, subject: user.id, displayName: displayName || 'Sune member' };
}

export async function registerDiscord(app: FastifyInstance, pool: pg.Pool, config: Config, transport: AuthFetch = (url, init) => fetch(url, init)) {
  const configured = config.discord!;
  // Discord's documented web flow is OAuth2, with no discovery or OIDC ID token.
  const client = new oauth.Configuration({ issuer: discordIssuer, authorization_endpoint: authorizationEndpoint, token_endpoint: tokenEndpoint },
    configured.clientId, configured.clientSecret, oauth.ClientSecretBasic(configured.clientSecret));
  client.timeout = 8;
  client[oauth.customFetch] = (url, init) => boundedFetch(url, init as RequestInit, transport);
  const redirectUri = config.origin + '/auth/callback';
  const flowCookie = config.origin.startsWith('https:') ? '__Host-sune_discord' : 'sune_discord';
  app.get('/auth/login', { schema: loginSchema, config: authRateLimit }, async (request, reply) => {
    const returnTo = localReturnTo((request.query as { returnTo?: string }).returnTo);
    const state = token(), browser = token();
    await pool.query('DELETE FROM oidc_flows WHERE expires_at<now()');
    await pool.query("INSERT INTO oidc_flows(state_hash,browser_hash,encrypted_payload,expires_at) VALUES($1,$2,$3,now()+interval '5 minutes')",
      [hash(state), hash(browser), seal({ provider: 'discord', clientId: configured.clientId, redirectUri, returnTo }, config.flowKey)]);
    reply.setCookie(flowCookie, browser, { ...sessionCookie(config), maxAge: 300 });
    return reply.redirect(oauth.buildAuthorizationUrl(client, { redirect_uri: redirectUri, response_type: 'code', scope: 'identify', state, prompt: 'consent' }).href);
  });
  app.get('/auth/callback', { schema: callbackSchema, config: authRateLimit }, async (request, reply) => {
    reply.clearCookie(flowCookie, { path: '/', secure: config.origin.startsWith('https:'), httpOnly: true, sameSite: 'lax' });
    const incoming = new URL(request.url, config.origin);
    const state = incoming.searchParams.get('state'), browser = request.cookies[flowCookie];
    if (['state', 'code', 'error', 'iss'].some(name => incoming.searchParams.getAll(name).length > 1) ||
        !state || !/^[A-Za-z0-9_-]{43}$/.test(state) || !browser || !/^[A-Za-z0-9_-]{43}$/.test(browser)) throw callbackInvalid();
    const stored = await pool.query('DELETE FROM oidc_flows WHERE state_hash=$1 AND browser_hash=$2 AND expires_at>now() RETURNING encrypted_payload', [hash(state), hash(browser)]);
    if (!stored.rows[0]) throw callbackInvalid();
    let returnTo: string;
    let identity: ReturnType<typeof discordIdentity>;
    try {
      const flow = unseal(stored.rows[0].encrypted_payload, config.flowKey) as Record<string, unknown>;
      if (!flow || flow.provider !== 'discord' || flow.clientId !== configured.clientId || flow.redirectUri !== redirectUri) throw callbackInvalid();
      returnTo = localReturnTo(flow.returnTo);
      const error = incoming.searchParams.get('error'), code = incoming.searchParams.get('code');
      if (error && !code && error === 'access_denied') throw new ApiError(400, 'AUTH_CANCELLED', 'Discord sign-in was cancelled; start again when ready');
      if (error || !code || code.length > 2048) throw callbackInvalid();
      const callback = new URL(redirectUri + incoming.search);
      const tokens = await oauth.authorizationCodeGrant(client, callback, { expectedState: state, idTokenExpected: false });
      if (tokens.token_type.toLowerCase() !== 'bearer' || tokens.scope !== 'identify' || !tokens.expires_in || tokens.expires_in <= 0 || tokens.id_token) throw callbackInvalid();
      const response = await oauth.fetchProtectedResource(client, tokens.access_token, new URL(userEndpoint), 'GET');
      identity = discordIdentity(await response.json());
      // Access/refresh tokens are discarded; only Discord's stable user ID is persisted.
    } catch (error) {
      if (error instanceof ApiError) throw error;
      // openid-client wraps errors raised by customFetch. Preserve only our safe codes.
      if (error instanceof oauth.ClientError && error.cause instanceof ApiError) throw error.cause;
      throw callbackInvalid();
    }
    const raw = await finishSignIn(pool, identity, request.cookies[cookieName(config)]);
    reply.setCookie(cookieName(config), raw, sessionCookie(config));
    return reply.code(303).redirect(config.origin + returnTo);
  });
}
