import type { FastifyInstance } from 'fastify';
import { randomUUID } from 'node:crypto';

// A deliberately small Fetch adapter for the project's shared route definitions.
// It has no Node server/plugin boot lifecycle and executes precompiled schemas.
type RequestData = { id: string; method: string; url: string; headers: Record<string,string>;
  cookies: Record<string,string>; query: Record<string,unknown>; params: Record<string,string>;
  body: unknown; principal: unknown; routeOptions: { url?: string } };
type Handler = (request: RequestData, reply: Reply) => unknown | Promise<unknown>;
type Hooks = Record<string, Handler[]>;
type Schema = Record<string, unknown> & { response?: Record<string, unknown> };
type Compiler = (input: { schema: unknown }) => ((value: unknown) => unknown) & { errors?: unknown };
type Route = { method: string; url: string; schema: Schema; handler: Handler; hooks: Hooks };
class Reply {
  statusCode = 200; headers: Record<string, string | string[]> = {}; value: unknown; sent = false;
  header(name: string, value: string) { this.headers[name.toLowerCase()] = value; return this; }
  code(status: number) { this.statusCode = status; return this; }
  send(value?: unknown) { this.value = value; this.sent = true; return this; }
  redirect(location: string) { if (this.statusCode === 200) this.statusCode = 302; this.header('Location', location); return this.send(); }
  setCookie(name: string, value: string, options: { path?: string; secure?: boolean; httpOnly?: boolean; sameSite?: string; maxAge?: number }) {
    const cookie = `${name}=${encodeURIComponent(value)}; Path=${options.path ?? '/'}${options.maxAge !== undefined ? '; Max-Age='+options.maxAge : ''}${options.httpOnly ? '; HttpOnly' : ''}${options.secure ? '; Secure' : ''}; SameSite=${options.sameSite ?? 'lax'}`;
    const current = this.headers['set-cookie'];
    this.headers['set-cookie'] = [...(Array.isArray(current) ? current : current ? [current] : []), cookie]; return this;
  }
  clearCookie(name: string, options: Parameters<Reply['setCookie']>[2]) { return this.setCookie(name, '', { ...options, maxAge: 0 }); }
}
function frameworkError(statusCode: number, validation = false) { return Object.assign(new Error('Request rejected'), { statusCode, validation }); }
function cookies(header = '') {
  const values: Record<string,string> = Object.create(null);
  for (const part of header.split(';')) {
    const separator = part.indexOf('='); if (separator < 1) continue;
    const name = part.slice(0,separator).trim();
    // Duplicate security cookies are ambiguous; fail authentication closed.
    if (name in values) { values[name] = ''; continue; }
    try { values[name] = decodeURIComponent(part.slice(separator+1).trim()); } catch { values[name] = ''; }
  }
  return values;
}
function match(pattern: string, pathname: string) {
  const parts = pattern.split('/'), incoming = pathname.split('/');
  if (parts.length !== incoming.length) return null;
  const params: Record<string,string> = Object.create(null);
  for (let i=0; i<parts.length; i++) {
    const part = parts[i]!;
    if (part.startsWith(':')) { try { params[part.slice(1)] = decodeURIComponent(incoming[i]!); } catch { throw frameworkError(400); } }
    else if (part !== incoming[i]) return null;
  }
  return params;
}
export function fetchRouter(): FastifyInstance {
  const routes: Route[] = [];
  let validator: Compiler, serializer: Compiler, errorHandler: (error: unknown, request: RequestData, reply: Reply) => unknown;
  let notFound: Handler;
  function scope(prefix = '', hooks: Hooks = {}) {
    const api = {
      log: { info() {}, error() {} },
      decorateRequest() {},
      setValidatorCompiler(fn: Compiler) { validator = fn; },
      setSerializerCompiler(fn: Compiler) { serializer = fn; },
      setErrorHandler(fn: typeof errorHandler) { errorHandler = fn; },
      setNotFoundHandler(fn: Handler) { notFound = fn; },
      addHook(name: string, fn: Handler) { (hooks[name] ??= []).push(fn); },
      async register(plugin: (instance: unknown) => Promise<unknown>, options?: { prefix?: string }) {
        const childHooks = Object.fromEntries(Object.entries(hooks).map(([name,fns])=>[name,[...fns]]));
        await plugin(scope(prefix+(options?.prefix ?? ''),childHooks));
      },
      async ready() {}, async close() {},
      async inject(input: { method: string; url: string; headers: Record<string,string>; payload?: Buffer }) {
        const url = new URL(input.url, 'https://router.invalid');
        const reply = new Reply();
        const headers = Object.fromEntries(Object.entries(input.headers).map(([name,value])=>[name.toLowerCase(),value]));
        const query: Record<string,unknown> = Object.create(null);
        for (const name of url.searchParams.keys()) { const all = url.searchParams.getAll(name); query[name] = all.length === 1 ? all[0] : all; }
        const request: RequestData = { id: randomUUID(), method: input.method, url: input.url, headers, cookies: cookies(headers.cookie),
          query, params: {}, body: undefined, principal: null, routeOptions: {} };
        let route: Route | undefined;
        try {
          route = routes.find(candidate => (candidate.method === input.method || candidate.method === '*' || input.method === 'HEAD' && candidate.method === 'GET') && match(candidate.url,url.pathname));
          request.routeOptions = { ...(route ? { url: route.url } : {}) };
          const activeHooks = route?.hooks ?? hooks;
          for (const fn of activeHooks.onRequest ?? []) await fn(request,reply);
          if (!route) await notFound(request,reply);
          else {
            request.params = match(route.url,url.pathname)!;
            if (input.payload?.length) {
              if (!/^application\/json(?:\s*;|$)/i.test(headers['content-type'] ?? '')) throw frameworkError(415);
              try { request.body = JSON.parse(input.payload.toString('utf8')); } catch { throw frameworkError(400); }
            }
            for (const fn of activeHooks.preValidation ?? []) await fn(request,reply);
            for (const [part,value] of [['querystring',request.query],['params',request.params],['body',request.body]] as const) {
              if (route.schema[part] && !validator({ schema: route.schema[part] })(value)) throw frameworkError(400,true);
            }
            const value = await route.handler(request,reply);
            if (!reply.sent) reply.send(value);
          }
        } catch (error) { await errorHandler(error,request,reply); }
        const schema = route?.schema.response?.[reply.statusCode] ?? route?.schema.response?.[Math.floor(reply.statusCode/100)+'xx'];
        let encoded: string;
        try { encoded = reply.value === undefined ? '' : schema ? serializer({ schema })(reply.value) as string : JSON.stringify(reply.value); }
        catch { reply.statusCode=500; encoded=JSON.stringify({ error:{code:'INTERNAL_ERROR',message:'The request could not be completed',retryable:false},meta:{requestId:request.id} }); }
        if (encoded) reply.header('Content-Type','application/json; charset=utf-8');
        for (const fn of route?.hooks.onResponse ?? hooks.onResponse ?? []) await fn(request,reply);
        return { statusCode: reply.statusCode, headers: reply.headers, rawPayload: Buffer.from(encoded) };
      }
    };
    for (const [method,name] of [['GET','get'],['POST','post'],['PATCH','patch'],['*','all']]) {
      Object.assign(api,{[name!]: (url: string, options: { schema?: Schema }, handler: Handler) => {
        routes.push({ method: method!, url: prefix+url, schema: options.schema ?? {}, handler, hooks: Object.fromEntries(Object.entries(hooks).map(([name,fns])=>[name,[...fns]])) });
      }});
    }
    return api;
  }
  return scope() as unknown as FastifyInstance;
}
