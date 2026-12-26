import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { createServer as createNetServer } from 'node:net';
import { randomBytes, randomUUID } from 'node:crypto';
import { createReadStream, existsSync } from 'node:fs';
import { mkdir, readFile, rename, rm, stat, unlink, writeFile } from 'node:fs/promises';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { register } from 'node:module';
import { fileURLToPath } from 'node:url';
import { LocalPostgres } from './local-postgres.js';
import { readConfig } from '../src/config.js';
import { createPool } from '../src/db.js';
import { migrate } from '../src/migrate.js';
import { buildApp } from '../src/app.js';
import { cookieName, finishSignIn, sessionCookie } from '../src/sessions.js';

let oauthModulePromise: Promise<typeof import('../src/agent-oauth.js')> | undefined;
function loadAgentOAuth() {
  if (!oauthModulePromise) {
    // @cloudflare/workers-oauth-provider imports WorkerEntrypoint from cloudflare:workers.
    const hook = 'export function resolve(s,c,n){return s==="cloudflare:workers"?{url:"cloudflare:workers",shortCircuit:true}:n(s,c);}export function load(u,c,n){return u==="cloudflare:workers"?{format:"module",source:"export class WorkerEntrypoint{constructor(ctx,env){this.ctx=ctx;this.env=env;}}",shortCircuit:true}:n(u,c);}';
    register('data:text/javascript,' + encodeURIComponent(hook));
    oauthModulePromise = import('../src/agent-oauth.js');
  }
  return oauthModulePromise;
}

type KvRecord = { value: string; expiresAt: number | null };

// Minimal Cloudflare KV shim persisted on disk so OAuth grants survive studio restarts.
export class LocalOAuthKV {
  private readonly store = new Map<string, KvRecord>();
  private writeChain: Promise<void> = Promise.resolve();

  constructor(private readonly filePath: string) {}

  async load() {
    try {
      const raw = JSON.parse(await readFile(this.filePath, 'utf8')) as Record<string, KvRecord>;
      const now = Date.now();
      for (const [key, entry] of Object.entries(raw || {})) {
        if (entry && typeof entry.value === 'string' && (entry.expiresAt === null || entry.expiresAt > now)) {
          this.store.set(key, entry);
        }
      }
    } catch {
      // Fresh studio data starts with an empty KV store.
    }
  }

  private persist() {
    const snapshot: Record<string, KvRecord> = {};
    const now = Date.now();
    for (const [key, entry] of this.store.entries()) {
      if (entry.expiresAt === null || entry.expiresAt > now) snapshot[key] = entry;
      else this.store.delete(key);
    }
    const payload = JSON.stringify(snapshot, null, 2) + '\n';
    this.writeChain = this.writeChain.then(async () => {
      await mkdir(dirname(this.filePath), { recursive: true });
      const tmp = `${this.filePath}.${randomUUID()}.tmp`;
      await writeFile(tmp, payload, { encoding: 'utf8', mode: 0o600 });
      await rename(tmp, this.filePath).finally(() => unlink(tmp).catch(() => {}));
    }).catch(() => {});
    return this.writeChain;
  }

  private readValid(key: string): KvRecord | null {
    const entry = this.store.get(key);
    if (!entry) return null;
    if (entry.expiresAt !== null && entry.expiresAt <= Date.now()) {
      this.store.delete(key);
      return null;
    }
    return entry;
  }

  async get(key: string, options?: string | { type?: string }) {
    const entry = this.readValid(key);
    if (!entry) return null;
    const type = typeof options === 'string' ? options : options?.type;
    if (type === 'json') {
      try { return JSON.parse(entry.value); } catch { return null; }
    }
    return entry.value;
  }

  async put(key: string, value: string, options?: { expiration?: number; expirationTtl?: number }) {
    const now = Date.now();
    let expiresAt: number | null = null;
    if (typeof options?.expiration === 'number') expiresAt = options.expiration * 1000;
    else if (typeof options?.expirationTtl === 'number') expiresAt = now + options.expirationTtl * 1000;
    this.store.set(key, { value: String(value), expiresAt });
    await this.persist();
  }

  async delete(key: string) {
    if (this.store.delete(key)) await this.persist();
  }

  async list(options?: { prefix?: string; limit?: number; cursor?: string }) {
    const prefix = options?.prefix ?? '';
    const limit = Math.max(1, Math.min(1000, options?.limit ?? 1000));
    const offset = options?.cursor ? Math.max(0, Number(options.cursor) || 0) : 0;
    const now = Date.now();
    const matched: { name: string; expiration?: number }[] = [];
    for (const [name, entry] of this.store.entries()) {
      if (entry.expiresAt !== null && entry.expiresAt <= now) {
        this.store.delete(name);
        continue;
      }
      if (!prefix || name.startsWith(prefix)) {
        matched.push(entry.expiresAt !== null ? { name, expiration: Math.floor(entry.expiresAt / 1000) } : { name });
      }
    }
    matched.sort((a, b) => a.name.localeCompare(b.name));
    const page = matched.slice(offset, offset + limit);
    const nextOffset = offset + page.length;
    const done = nextOffset >= matched.length;
    return { keys: page, list_complete: done, ...(done ? {} : { cursor: String(nextOffset) }) };
  }
}

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.woff2': 'font/woff2',
  '.mp3': 'audio/mpeg',
  '.ico': 'image/x-icon'
};

type StudioMeta = { pgPassword: string; cursorKey: string; flowKey: string };

async function freePort(): Promise<number> {
  const socket = createNetServer();
  await new Promise<void>(done => socket.listen(0, '127.0.0.1', done));
  const address = socket.address();
  await new Promise<void>((done, reject) => socket.close(err => err ? reject(err) : done()));
  if (!address || typeof address === 'string') throw new Error('No loopback port available');
  return address.port;
}

async function readBody(req: IncomingMessage, maxBytes = 65536): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.byteLength;
    if (total > maxBytes) throw new Error('BODY_TOO_LARGE');
    chunks.push(buf);
  }
  return Buffer.concat(chunks, total);
}

function serializeCookie(name: string, value: string, opts: ReturnType<typeof sessionCookie>) {
  const parts = [`${name}=${encodeURIComponent(value)}`, `Path=${opts.path}`, `Max-Age=${opts.maxAge}`, 'HttpOnly', 'SameSite=Lax'];
  if (opts.secure) parts.push('Secure');
  return parts.join('; ');
}

function forwardWebResponse(res: ServerResponse, webRes: Response) {
  const headers: Record<string, string | string[]> = {};
  const setCookies = typeof webRes.headers.getSetCookie === 'function' ? webRes.headers.getSetCookie() : [];
  webRes.headers.forEach((value, key) => {
    if (key.toLowerCase() !== 'set-cookie') headers[key] = value;
  });
  if (setCookies.length) headers['set-cookie'] = setCookies;
  res.writeHead(webRes.status, headers);
  if (!webRes.body) { res.end(); return; }
  const reader = webRes.body.getReader();
  const pump = async () => {
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!res.destroyed) res.write(value);
      }
    } finally {
      if (!res.destroyed) res.end();
    }
  };
  void pump();
}

async function serveStatic(req: IncomingMessage, res: ServerResponse, rootDir: string, pathname: string) {
  let rel = pathname === '/' ? '/index.html' : pathname;
  try { rel = decodeURIComponent(rel); } catch { res.writeHead(400); res.end('Bad path'); return; }
  if (rel.includes('\0') || rel.includes('..')) { res.writeHead(403); res.end('Forbidden'); return; }
  const target = resolve(rootDir, '.' + rel);
  if (target !== rootDir && !target.startsWith(rootDir + sep)) { res.writeHead(403); res.end('Forbidden'); return; }
  let info;
  try { info = await stat(target); } catch { res.writeHead(404); res.end('Not found'); return; }
  if (!info.isFile()) { res.writeHead(404); res.end('Not found'); return; }

  const contentType = MIME_TYPES[extname(target).toLowerCase()] || 'application/octet-stream';
  const range = req.headers.range;
  if (range && /^bytes=\d*-\d*$/.test(range)) {
    const [startRaw, endRaw] = range.slice(6).split('-');
    const start = startRaw ? Number(startRaw) : 0;
    const end = endRaw ? Math.min(Number(endRaw), info.size - 1) : info.size - 1;
    if (start <= end && start < info.size) {
      res.writeHead(206, {
        'content-type': contentType,
        'accept-ranges': 'bytes',
        'content-range': `bytes ${start}-${end}/${info.size}`,
        'content-length': String(end - start + 1),
        'cache-control': 'no-cache'
      });
      if (req.method === 'HEAD') { res.end(); return; }
      createReadStream(target, { start, end }).pipe(res);
      return;
    }
  }
  res.writeHead(200, {
    'content-type': contentType,
    'accept-ranges': 'bytes',
    'content-length': String(info.size),
    'cache-control': 'no-cache'
  });
  if (req.method === 'HEAD') { res.end(); return; }
  createReadStream(target).pipe(res);
}

export type StudioOptions = { port?: number; dataDir?: string; reset?: boolean; previewDir?: string; silent?: boolean };

export async function startStudioServer(options: StudioOptions = {}) {
  if (process.env.NODE_ENV === 'production') throw new Error('Local studio server cannot run in production');
  const scriptDir = dirname(fileURLToPath(import.meta.url));
  const backendRoot = resolve(scriptDir, '..', '..');
  const dataDir = resolve(options.dataDir ?? join(backendRoot, '.local', 'studio-data'));
  const previewDir = resolve(options.previewDir ?? join(backendRoot, '..', 'sune-preview'));
  const pgDir = join(dataDir, 'pg');
  const kvFile = join(dataDir, 'oauth-kv.json');
  const metaFile = join(dataDir, 'studio-meta.json');

  if (options.reset) await rm(dataDir, { recursive: true, force: true });
  await mkdir(dataDir, { recursive: true });

  let meta: StudioMeta;
  if (existsSync(metaFile)) {
    meta = JSON.parse(await readFile(metaFile, 'utf8')) as StudioMeta;
  } else {
    meta = {
      pgPassword: randomBytes(24).toString('hex'),
      cursorKey: randomBytes(32).toString('base64'),
      flowKey: randomBytes(32).toString('base64')
    };
    await writeFile(metaFile, JSON.stringify(meta, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 });
  }

  const pgPort = await freePort();
  const cluster = new LocalPostgres({
    databaseDir: pgDir,
    port: pgPort,
    user: 'sune_studio',
    password: meta.pgPassword,
    persistent: true,
    createPostgresUser: false,
    authMethod: 'scram-sha-256',
    postgresFlags: ['-h', '127.0.0.1'],
    initdbFlags: ['--encoding=UTF8', '--locale=C'],
    onLog: () => {},
    onError: () => {}
  });

  const existingCluster = existsSync(join(pgDir, 'PG_VERSION'));
  if (!existingCluster) await cluster.initialise();
  await cluster.start();
  let pool: ReturnType<typeof createPool> | undefined;
  let app: Awaited<ReturnType<typeof buildApp>> | undefined;
  try {
    if (!existingCluster) await cluster.createDatabase('sune_studio');

    const httpPort = options.port ?? Number(process.env.PORT ?? 4300);
    const actualPort = httpPort === 0 ? await freePort() : httpPort;
    const origin = `http://127.0.0.1:${actualPort}`;
    const config = readConfig({
      NODE_ENV: 'development',
      HOST: '127.0.0.1',
      PORT: String(actualPort),
      PUBLIC_ORIGIN: origin,
      DATABASE_URL: `postgresql://sune_studio:${meta.pgPassword}@127.0.0.1:${pgPort}/sune_studio`,
      CURSOR_SIGNING_KEY: meta.cursorKey,
      OIDC_FLOW_KEY: meta.flowKey
    });

    pool = createPool(config);
    pool.on('error', () => {});
    await migrate(pool);

    // Ensure a default studio owner and workspace exist so first sign-in lands in an active workspace.
    await finishSignIn(pool, { issuer: 'urn:sune:studio', subject: 'studio-owner', displayName: 'Studio Owner' });
    await pool.query('UPDATE sessions SET revoked_at=now() WHERE token_hash IS NOT NULL AND revoked_at IS NULL AND expires_at>now()');
    const ownerRow = (await pool.query("SELECT user_id FROM identities WHERE issuer='urn:sune:studio' AND subject='studio-owner'")).rows[0];
    const existingWs = (await pool.query('SELECT workspace_id FROM memberships WHERE user_id=$1 LIMIT 1', [ownerRow.user_id])).rows[0];
    if (!existingWs) {
      const wid = randomUUID();
      await pool.query("INSERT INTO workspaces(id,name) VALUES($1,'Sune Dual-AI Studio')", [wid]);
      await pool.query("INSERT INTO memberships(workspace_id,user_id,role) VALUES($1,$2,'owner')", [wid, ownerRow.user_id]);
      await pool.query("INSERT INTO workspace_entitlements(workspace_id,instance_limit,plan_version,status) VALUES($1,5,'studio','active')", [wid]);
    }

    const kv = new LocalOAuthKV(kvFile);
    await kv.load();
    const { agentOAuth, oauthInstanceId } = await loadAgentOAuth();
    app = await buildApp(pool, config, { rateLimits: false, mcpAvailable: true });
    await app.ready();

    const activePool = pool;
    const activeApp = app;
    const ctx = { waitUntil: (promise: Promise<unknown>) => { void promise.catch(() => {}); } };

    const server = createServer(async (req, res) => {
      try {
        const method = req.method || 'GET';
        const url = new URL(req.url || '/', origin);
        const pathname = url.pathname;

        // Local Studio one-click login avoids external Discord credentials while keeping real DB sessions.
        if (pathname === '/auth/providers' && method === 'GET') {
          res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
          res.end(JSON.stringify({ data: { providers: [{ id: 'discord', loginUrl: '/auth/login' }] }, meta: { requestId: randomUUID() } }));
          return;
        }
        if (pathname === '/auth/login' && method === 'GET') {
          const rawCookie = await finishSignIn(activePool, { issuer: 'urn:sune:studio', subject: 'studio-owner', displayName: 'Studio Owner' });
          const rawReturn = url.searchParams.get('returnTo') ?? '';
          const returnTo = rawReturn.startsWith('/') && !rawReturn.startsWith('//') && !/[\r\n]/.test(rawReturn) ? rawReturn : '/#/dashboard/overview';
          res.writeHead(302, {
            'set-cookie': serializeCookie(cookieName(config), rawCookie, sessionCookie(config)),
            location: returnTo,
            'cache-control': 'no-store'
          });
          res.end();
          return;
        }

        if (oauthInstanceId(pathname)) {
          const body = ['GET', 'HEAD'].includes(method) ? undefined : await readBody(req);
          const headers = new Headers();
          for (const [key, value] of Object.entries(req.headers)) {
            if (value === undefined) continue;
            if (Array.isArray(value)) for (const item of value) headers.append(key, item);
            else headers.set(key, value);
          }
          const webReq = new Request(url.toString(), {
            method,
            headers,
            ...(body && body.byteLength ? { body: new Uint8Array(body) } : {})
          });
          const webRes = await agentOAuth(webReq, activePool, config, { OAUTH_KV: kv }, ctx as Parameters<typeof agentOAuth>[4]);
          forwardWebResponse(res, webRes);
          return;
        }

        if (pathname.startsWith('/api/') || pathname.startsWith('/auth/') || pathname === '/healthz' || pathname === '/readyz') {
          const payload = ['GET', 'HEAD'].includes(method) ? undefined : await readBody(req);
          const injected = await activeApp.inject({
            method: method as 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'OPTIONS' | 'HEAD',
            url: url.pathname + url.search,
            headers: req.headers,
            ...(payload && payload.byteLength ? { payload } : {})
          });
          const outHeaders: Record<string, string | string[]> = {};
          for (const [key, value] of Object.entries(injected.headers)) {
            if (value !== undefined) outHeaders[key] = Array.isArray(value) ? value.map(String) : String(value);
          }
          res.writeHead(injected.statusCode, outHeaders);
          res.end(injected.rawPayload);
          return;
        }

        await serveStatic(req, res, previewDir, pathname);
      } catch (error) {
        const status = error instanceof Error && error.message === 'BODY_TOO_LARGE' ? 413 : 500;
        if (!res.headersSent) {
          res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ error: { code: status === 413 ? 'BODY_TOO_LARGE' : 'STUDIO_ERROR' } }));
        }
      }
    });

    await new Promise<void>(done => server.listen(actualPort, '127.0.0.1', done));
    if (!options.silent) {
      console.log(`Sune Local Full-Stack Studio ready: ${origin}`);
      console.log(`  - Sign in (1-click local owner): ${origin}/auth/login`);
      console.log(`  - Dashboard & Connect:           ${origin}/#/connect`);
      console.log(`  - Persisted data directory:      ${dataDir}`);
      console.log('  - Press Ctrl+C to stop cleanly.');
    }

    let stopped = false;
    const stop = async () => {
      if (stopped) return;
      stopped = true;
      await new Promise<void>(done => server.close(() => done()));
      await activeApp.close();
      await activePool.end();
      await cluster.stop();
    };

    return { origin, port: actualPort, pool: activePool, kv, stop };
  } catch (error) {
    await app?.close().catch(() => {});
    await pool?.end().catch(() => {});
    await cluster.stop().catch(() => {});
    throw error;
  }
}

const isEntry = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (isEntry) {
  const args = process.argv.slice(2);
  let port = Number(process.env.PORT ?? 4300);
  let reset = false;
  let dataDir: string | undefined;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--port' && args[i + 1]) port = Number(args[++i]);
    else if (args[i] === '--reset') reset = true;
    else if (args[i] === '--data-dir' && args[i + 1]) dataDir = args[++i];
  }
  const studio = await startStudioServer({ port, reset, ...(dataDir ? { dataDir } : {}) });
  const shutdown = () => { void studio.stop().finally(() => process.exit(0)); };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}
