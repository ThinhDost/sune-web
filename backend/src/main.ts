import { readConfig } from './config.js';
import { createPool } from './db.js';
import { buildApp } from './app.js';

async function main() {
  const config = readConfig(), pool = createPool(config);
  pool.on('error',() => { console.error('Database connection failed; details omitted to protect credentials'); });
  try {
    const app = await buildApp(pool,config,{logging:true});
    let stopping = false;
    const close = async () => { if (stopping) return; stopping=true; await app.close(); await pool.end(); };
    process.once('SIGINT',() => { void close(); }); process.once('SIGTERM',() => { void close(); });
    await app.listen({host:config.host,port:config.port});
  } catch { await pool.end(); throw new Error('Backend could not start; check configuration, migrations and managed identity settings locally'); }
}
main().catch(() => { console.error('Backend startup failed. Check the documented local configuration. Secret details are omitted.'); process.exitCode=1; });
