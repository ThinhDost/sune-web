import { env as bindings } from 'cloudflare:workers';
import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { buildApp } from './app.js';
import { readConfig } from './config.js';
import { hash } from './security.js';
import validators from '../.local/compiled/validators.cjs';
import serializers from '../.local/compiled/serializers.cjs';
import type { FastifyInstance } from 'fastify';
import { fetchRouter } from './fetch-router.js';
import { agentOAuth,oauthInstanceId } from './agent-oauth.js';
import { oauthDiagnosticSink } from './oauth-diagnostics.js';

type Limiter = { limit(input: { key: string }): Promise<{ success: boolean }> };
export type WorkerEnv = {
  PUBLIC_ORIGIN: string; DISCORD_CLIENT_ID: string; DISCORD_CLIENT_SECRET: string;
  CURSOR_SIGNING_KEY: string; OIDC_FLOW_KEY: string;
  HYPERDRIVE: { connectionString: string }; AUTH_LIMITER: Limiter; API_LIMITER: Limiter;
  MCP_ENABLED?: string; OAUTH_KV?: unknown; OAUTH_DIAGNOSTICS?: string;
};
const env = bindings as unknown as WorkerEnv;
const config = readConfig({ NODE_ENV: 'production', PUBLIC_ORIGIN: env.PUBLIC_ORIGIN,
  // Config validation has no socket side effects. Actual credentials come ONLY
  // from the request's Hyperdrive binding, never this inert loopback value.
  DATABASE_URL: 'postgresql://unused:unused@127.0.0.1/sune',
  DISCORD_CLIENT_ID: env.DISCORD_CLIENT_ID, DISCORD_CLIENT_SECRET: env.DISCORD_CLIENT_SECRET,
  CURSOR_SIGNING_KEY: env.CURSOR_SIGNING_KEY, OIDC_FLOW_KEY: env.OIDC_FLOW_KEY });

const database = new AsyncLocalStorage<pg.Pool>();
// Reuse every domain/auth route while keeping all sockets request-scoped.
const scopedPool = new Proxy({} as pg.Pool, { get(_target, key) {
  const pool = database.getStore();
  if (!pool) throw new Error('Database access requires a request context');
  const value = Reflect.get(pool, key);
  return typeof value === 'function' ? value.bind(pool) : value;
} });
const compilers = {
  validator: (({ schema }) => { const fn = validators[hash(JSON.stringify(schema))]; if (!fn) throw new Error('Uncompiled request schema'); return fn; }) as NonNullable<FastifyInstance['validatorCompiler']>,
  serializer: (({ schema }) => { const fn = serializers[hash(JSON.stringify(schema))]; if (!fn) throw new Error('Uncompiled response schema'); return fn; }) as NonNullable<FastifyInstance['serializerCompiler']>
};

const securityHeaders = { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer', 'x-frame-options': 'DENY' };
function failure(status: number, code: string, message: string) {
  return Response.json({ error: { code, message, retryable: [429,503].includes(status) },
    meta: { requestId: randomUUID() } }, { status, headers: { ...securityHeaders, ...(status === 429 ? { 'retry-after': '60' } : {}) } });
}
async function boundedBody(request: Request) {
  if (!request.body) return undefined;
  if (Number(request.headers.get('content-length')) > 16384) { await request.body.cancel(); throw new Error('BODY_TOO_LARGE'); }
  const reader = request.body.getReader(), chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read(); if (done) break;
      size += value.byteLength; if (size > 16384) throw new Error('BODY_TOO_LARGE');
      chunks.push(value);
    }
  } finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
  return Buffer.concat(chunks, size);
}

export default {
  async fetch(request: Request, env: WorkerEnv, ctx: { waitUntil(promise: Promise<unknown>): void }): Promise<Response> {
    const url = new URL(request.url);
    if(request.url.length>8192)return failure(414,'URL_TOO_LARGE','Request URL is too large');
    // Pages preview deployments must never access the production sessions/DB.
    if (url.origin !== config.origin) return failure(403, 'ORIGIN_REJECTED', 'Use the official Sune website');
    const ip = request.headers.get('x-sune-client-ip'); // supplied by the private Pages gateway
    if (!ip) return failure(403, 'GATEWAY_REQUIRED', 'Use the official Sune website');
    try {
      const key = hash(ip);
      if (!(await env.API_LIMITER.limit({ key })).success ||
          ((['/auth/login','/auth/callback','/api/v1/connectors/enroll'].includes(url.pathname) || url.pathname.startsWith('/oauth/')) && !(await env.AUTH_LIMITER.limit({ key: key + ':' + (url.pathname.startsWith('/oauth/')?'agent-oauth':url.pathname) })).success)) {
        return failure(429, 'RATE_LIMITED', 'Please wait before trying again');
      }
    } catch { return failure(503, 'RATE_LIMIT_UNAVAILABLE', 'Please try again later'); }
    let payload: Buffer | undefined;
    try { payload = await boundedBody(request); }
    catch { return failure(413, 'BODY_TOO_LARGE', 'Request body is too large'); }
    const pool = new pg.Pool({ connectionString: env.HYPERDRIVE.connectionString, max: 2,
      connectionTimeoutMillis: 5000, idleTimeoutMillis: 1000, statement_timeout: 5000 });
    pool.on('error', () => {}); // raw driver errors may contain connection details
    let streamOwnsPool=false;
    try {
      return await database.run(pool, async () => {
        const mcpAvailable=env.MCP_ENABLED==='true' && !!env.OAUTH_KV;
        const instanceId=oauthInstanceId(url.pathname);
        if(instanceId) {
          if(!mcpAvailable)return failure(503,'MCP_NOT_READY','MCP authorization is not enabled');
          const oauthRequest=new Request(request.url,{method:request.method,headers:request.headers,...(payload?{body:new Uint8Array(payload)}:{})});
          const response=await agentOAuth(oauthRequest,pool,config,{OAUTH_KV:env.OAUTH_KV},ctx as Parameters<typeof agentOAuth>[4],
            oauthDiagnosticSink(env.OAUTH_DIAGNOSTICS,env.PUBLIC_ORIGIN,event=>console.warn(JSON.stringify(event))));
          const responseHeaders=new Headers(response.headers);
          for(const [name,value]of Object.entries(securityHeaders))responseHeaders.set(name,value);
          // The consent form needs a non-null browser-generated POST Origin.
          // Keep no-referrer for redirects, errors, discovery and token/MCP data.
          if(request.method==='GET' && url.pathname===`/oauth/${instanceId}/authorize` && response.status===200 && responseHeaders.get('content-type')?.startsWith('text/html'))responseHeaders.set('referrer-policy','same-origin');
          if(!response.body)return new Response(null,{status:response.status,headers:responseHeaders});
          // SDK SSE responses remain streams. Keep the request's DB sockets alive
          // until delivery completes/cancels, bounded by the transport deadline.
          const reader=response.body.getReader();let finish!:()=>void;
          const done=new Promise<void>(resolve=>{finish=resolve;});let ended=false;
          const timeout=setTimeout(()=>{void reader.cancel().catch(()=>{});finish();},30000);
          const release=()=>{if(!ended){ended=true;clearTimeout(timeout);finish();}};
          streamOwnsPool=true;ctx.waitUntil(done.then(()=>pool.end()).catch(()=>{}));
          const body=new ReadableStream<Uint8Array>({
            async pull(controller){try{const chunk=await reader.read();if(chunk.done){controller.close();release();}else controller.enqueue(chunk.value);}catch(error){controller.error(error);release();}},
            async cancel(reason){try{await reader.cancel(reason);}finally{release();}}
          });
          return new Response(body,{status:response.status,headers:responseHeaders});
        }
        const headers = Object.fromEntries(request.headers);
        delete headers['x-sune-client-ip'];
        // App lifecycle and sockets belong to this request. Schemas are compiled
        // at build time; Workers never compile client-supplied code/schema.
        const app = await buildApp(scopedPool, config, { rateLimits: false, compilers, runtimeApp: fetchRouter(),mcpAvailable,
          // Workers does not implement redirect:'error'. Manual mode returns 3xx
          // to boundedFetch, which rejects it without forwarding credentials.
          authFetch: (url, init) => fetch(url, { ...init, redirect: 'manual' }) });
        let result;
        try { result = await app.inject({ method: request.method as 'GET', url: url.pathname + url.search,
          headers, ...(payload ? { payload } : {}) }); }
        finally { await app.close(); }
        const responseHeaders = new Headers();
        for (const [name, value] of Object.entries(result.headers)) {
          if (value === undefined || ['connection','keep-alive','transfer-encoding'].includes(name)) continue;
          if (Array.isArray(value)) for (const item of value) responseHeaders.append(name, item);
          else responseHeaders.set(name, String(value));
        }
        return new Response(request.method === 'HEAD' || [204,304].includes(result.statusCode) ? null : new Uint8Array(result.rawPayload),
          { status: result.statusCode, headers: responseHeaders });
      });
    } catch { return failure(503, 'SERVICE_UNAVAILABLE', 'Please try again later'); }
    finally { if(!streamOwnsPool)ctx.waitUntil(pool.end().catch(() => {})); }
  }
};
