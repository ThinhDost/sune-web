import { LocalPostgres } from './local-postgres.js';
import { mkdtemp, mkdir } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { createServer } from 'node:net';
import { randomBytes } from 'node:crypto';
import { readConfig } from '../src/config.js';
import { createPool } from '../src/db.js';
import { migrate } from '../src/migrate.js';
import { seedFixtures, fixtureIds } from '../src/fixtures.js';
import { buildApp } from '../src/app.js';

async function main() {
  if (process.env.NODE_ENV==='production') throw new Error('Local fixture mode cannot run in production');
  const localDir=resolve('.local'); await mkdir(localDir,{recursive:true});
  const databaseDir=await mkdtemp(join(localDir,'demo-pg-'));
  const socket=createServer(); await new Promise<void>(done=>socket.listen(0,'127.0.0.1',done));
  const address=socket.address(); if (!address || typeof address==='string') throw new Error('No local port available');
  await new Promise<void>((done,reject)=>socket.close(error=>error ? reject(error) : done()));
  const password=randomBytes(24).toString('hex'),port=address.port;
  const cluster=new LocalPostgres({databaseDir,port,user:'sune_demo',password,persistent:true,createPostgresUser:false,authMethod:'scram-sha-256',postgresFlags:['-h','127.0.0.1'],initdbFlags:['--encoding=UTF8','--locale=C'],onLog:()=>{},onError:()=>{}});
  let pool:ReturnType<typeof createPool>|undefined,app:Awaited<ReturnType<typeof buildApp>>|undefined;
  let stopping=false;
  const stop=async()=>{ if(stopping) return; stopping=true; if(app) await app.close(); if(pool) await pool.end(); await cluster.stop(); };
  process.once('SIGINT',()=>{ void stop(); }); process.once('SIGTERM',()=>{ void stop(); });
  try {
    await cluster.initialise(); await cluster.start(); await cluster.createDatabase('sune_demo');
    const config=readConfig({NODE_ENV:'development',HOST:'127.0.0.1',PORT:process.env.PORT ?? '4300',PUBLIC_ORIGIN:`http://127.0.0.1:${process.env.PORT ?? '4300'}`,DATABASE_URL:`postgresql://sune_demo:${password}@127.0.0.1:${port}/sune_demo`,ALLOW_FIXTURES:'true',DEV_LOGIN:'true'});
    pool=createPool(config); pool.on('error',()=>{}); await migrate(pool); await seedFixtures(pool,config); app=await buildApp(pool,config,{logging:true});
    await app.listen({host:config.host,port:config.port});
    console.log(`Sune local fixture API: ${config.origin}/healthz`);
    console.log('No Minecraft connection. Fresh dedicated local fixture database for this run. Ctrl+C stops it.');
    console.log('Public fixture identifiers:',fixtureIds);
  } catch { await stop(); throw new Error('Local demo failed; check Node 24, installed development dependencies and available local ports'); }
}
main().catch(()=>{ console.error('Local demo could not start. No production database or host was contacted.'); process.exitCode=1; });
