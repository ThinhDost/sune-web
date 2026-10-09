import * as oidc from 'openid-client';
import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import type { Config } from './config.js';
import { ApiError, hash, seal, token, unseal, localReturnTo } from './security.js';
import { finishSignIn, cookieName, sessionCookie } from './sessions.js';
import { loginSchema, callbackSchema, authRateLimit } from './auth-contract.js';

export async function registerOIDC(app: FastifyInstance, pool: pg.Pool, config: Config) {
  let client: oidc.Configuration | undefined;
  const configured = config.oidc;
  if (configured) {
    client = await oidc.discovery(new URL(configured.issuer), configured.clientId, configured.clientSecret);
    const metadata = client.serverMetadata();
    for (const uri of [metadata.authorization_endpoint, metadata.token_endpoint, metadata.jwks_uri]) {
      if (!uri || new URL(uri).protocol !== 'https:') throw new Error('OIDC provider endpoints must use HTTPS');
    }
  }
  const flowCookie = config.origin.startsWith('https:') ? '__Host-sune_oidc' : 'sune_oidc';
  app.get('/auth/login', { schema: loginSchema, config: authRateLimit }, async (request, reply) => {
    const returnTo = localReturnTo((request.query as { returnTo?: string }).returnTo);
    if (!client) throw new ApiError(503,'AUTH_NOT_CONFIGURED','Managed sign-in has not been configured');
    const state = oidc.randomState(), nonce = oidc.randomNonce(), verifier = oidc.randomPKCECodeVerifier(), browser = token();
    const challenge = await oidc.calculatePKCECodeChallenge(verifier);
    await pool.query('DELETE FROM oidc_flows WHERE expires_at<now()');
    await pool.query('INSERT INTO oidc_flows(state_hash,browser_hash,encrypted_payload,expires_at) VALUES($1,$2,$3,now()+interval \'5 minutes\')', [hash(state),hash(browser),seal({ provider: 'oidc', verifier, nonce, returnTo },config.flowKey)]);
    reply.setCookie(flowCookie,browser,{ ...sessionCookie(config), maxAge: 300 });
    reply.redirect(oidc.buildAuthorizationUrl(client,{ redirect_uri: config.origin+'/auth/callback', scope:'openid profile', response_type:'code', code_challenge: challenge, code_challenge_method:'S256', state, nonce }).href);
  });
  app.get('/auth/callback', { schema: callbackSchema, config: authRateLimit }, async (request, reply) => {
    reply.clearCookie(flowCookie,{ path:'/', secure:config.origin.startsWith('https:'), httpOnly:true, sameSite:'lax' });
    if (!client) throw new ApiError(503,'AUTH_NOT_CONFIGURED','Managed sign-in has not been configured');
    const incoming = new URL(request.url,config.origin);
    const callback = new URL('/auth/callback'+incoming.search,config.origin), state = callback.searchParams.get('state'), browser = request.cookies[flowCookie];
    if (['state','code','error','iss'].some(name => callback.searchParams.getAll(name).length>1)) throw new ApiError(400,'AUTH_CALLBACK_INVALID','Start sign-in again');
    if (!state || state.length>256 || !browser) throw new ApiError(400,'AUTH_CALLBACK_INVALID','Start sign-in again');
    const result = await pool.query('DELETE FROM oidc_flows WHERE state_hash=$1 AND browser_hash=$2 AND expires_at>now() RETURNING encrypted_payload',[hash(state),hash(browser)]);
    if (!result.rows[0]) throw new ApiError(400,'AUTH_CALLBACK_INVALID','Start sign-in again');
    try {
      const flow = unseal(result.rows[0].encrypted_payload,config.flowKey) as { provider:string;verifier:string;nonce:string;returnTo:string };
      if (flow.provider !== 'oidc') throw new Error('Wrong login provider');
      const tokens = await oidc.authorizationCodeGrant(client,callback,{ pkceCodeVerifier:flow.verifier, expectedState:state, expectedNonce:flow.nonce, idTokenExpected:true });
      const claims = tokens.claims(); if (!claims?.sub) throw new Error('Subject absent');
      const displayName = typeof claims.name === 'string' ? claims.name.trim().slice(0,100) : 'Sune member';
      const raw = await finishSignIn(pool,{ issuer: configured!.issuer, subject: claims.sub, displayName: displayName || 'Sune member' },request.cookies[cookieName(config)]);
      reply.setCookie(cookieName(config),raw,sessionCookie(config)); return reply.code(303).redirect(config.origin+localReturnTo(flow.returnTo));
    } catch { throw new ApiError(400,'AUTH_CALLBACK_INVALID','Sign-in could not be verified; start again'); }
  });
}
