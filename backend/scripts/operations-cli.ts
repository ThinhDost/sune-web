import { readFile,writeFile,mkdir,mkdtemp,realpath,lstat,open } from 'node:fs/promises';
import { parseEnv,promisify } from 'node:util';
import { randomBytes,randomUUID } from 'node:crypto';
import { fileURLToPath,pathToFileURL } from 'node:url';
import { resolve,join,relative,isAbsolute } from 'node:path';
import { execFile } from 'node:child_process';
import { createServer } from 'node:net';
import pg from 'pg';
import { LocalPostgres } from './local-postgres.js';
import { parseNeonInput,connectNeon } from './neon-setup.js';
import { captureSnapshot,encryptSnapshot,decryptSnapshot,restoreSnapshot,backupChecksum } from './application-backup.js';
import { maintenanceRun,operationsStatus } from './maintenance.js';
import { grantOperationsPrivileges } from './operations-privileges.js';
import { OperationsError } from './ops-schema.js';
import { assertProductionBackupIdentity } from './production-backup-identity.js';

const root=fileURLToPath(new URL('../../',import.meta.url)),localRoot=join(root,'.local'),runFile=promisify(execFile);
const within=(base:string,path:string)=>{const value=relative(base,path);return value!=='' && !isAbsolute(value) && value!=='..' && !value.startsWith('..\\') && !value.startsWith('../');};
async function privateDirectory(group:string) {
  await mkdir(localRoot,{recursive:true,mode:0o700});
  if(!within(await realpath(root),await realpath(localRoot)))throw new OperationsError('PRIVATE_PATH_REQUIRED');
  const parent=join(localRoot,group);await mkdir(parent,{recursive:true,mode:0o700});
  if(!within(await realpath(localRoot),await realpath(parent)))throw new OperationsError('PRIVATE_PATH_REQUIRED');
  const directory=await mkdtemp(join(parent,'run-'));
  if(process.platform==='win32') {
    const identity=(await runFile('whoami.exe',[],{windowsHide:true})).stdout.trim();
    await runFile('icacls.exe',[directory,'/inheritance:r','/grant:r',identity+':(OI)(CI)F','*S-1-5-18:(OI)(CI)F','*S-1-5-32-544:(OI)(CI)F'],{windowsHide:true});
  }
  return directory;
}
async function privateFile(path:string,max:number) {
  const absolute=resolve(root,path),info=await lstat(absolute),privateRoot=await realpath(localRoot);
  if(!within(await realpath(root),privateRoot) || !info.isFile() || info.isSymbolicLink() || info.size>max || !within(privateRoot,await realpath(absolute)))throw new OperationsError('PRIVATE_PATH_REQUIRED');
  return absolute;
}
async function save(file:string,bytes:Buffer|string) {
  const handle=await open(file,'wx',0o600);try{await handle.writeFile(bytes);await handle.sync();}finally{await handle.close();}
}
async function values() {
  try {
    const file=process.env.SUNE_OPERATIONS_ENV_FILE?await privateFile(process.env.SUNE_OPERATIONS_ENV_FILE,16384):join(root,'.env.operations');
    return parseEnv(await readFile(file,'utf8'));
  }catch{throw new OperationsError('OPERATIONS_ENV_REQUIRED');}
}
async function keyFromEnv(env:Record<string,string|undefined>) {
  if(!env.SUNE_BACKUP_KEY_FILE)throw new OperationsError('BACKUP_KEY_FILE_REQUIRED');
  const path=await privateFile(env.SUNE_BACKUP_KEY_FILE,2048),value=JSON.parse(await readFile(path,'utf8')) as {format?:string;key?:string};
  const key=Buffer.from(value.key ?? '','base64');
  if(value.format!=='sune-backup-key/1' || key.length!==32 || key.toString('base64')!==value.key)throw new OperationsError('BACKUP_KEY_INVALID');
  return {path,key};
}
export function parseOperationsArgs(args:string[]) {
  const mode=args[0] ?? 'help',allowed=['help','key-init','backup','rehearse','status','maintenance','roles'];
  if(!allowed.includes(mode))throw new OperationsError('OPERATIONS_USAGE');
  let database:string|undefined,file:string|undefined,apply=false,batch=200;
  const seen=new Set<string>();
  for(let i=1;i<args.length;i++) {
    const flag=args[i]!;if(seen.has(flag))throw new OperationsError('OPERATIONS_USAGE');seen.add(flag);
    if(flag==='--apply'){apply=true;continue;}
    const value=args[++i];if(!value || value.startsWith('--'))throw new OperationsError('OPERATIONS_USAGE');
    if(flag==='--database')database=value;else if(flag==='--file')file=value;else if(flag==='--batch')batch=Number(value);else throw new OperationsError('OPERATIONS_USAGE');
  }
  if(['help','key-init'].includes(mode) && args.length!==1 && args.length!==0)throw new OperationsError('OPERATIONS_USAGE');
  if(['backup','status','maintenance','roles'].includes(mode) && (!database || !/^[a-z][a-z0-9_]{0,62}$/.test(database) || file))throw new OperationsError('OPERATIONS_USAGE');
  if(mode==='rehearse' && (!file || database))throw new OperationsError('OPERATIONS_USAGE');
  if((apply || seen.has('--batch')) && mode!=='maintenance')throw new OperationsError('OPERATIONS_USAGE');
  if(!Number.isSafeInteger(batch) || batch<1 || batch>1000)throw new OperationsError('MAINTENANCE_BATCH_INVALID');
  return {mode,database,file,apply,batch};
}
async function connection(raw:string|undefined,database:string) {
  if(!raw)throw new OperationsError('OPERATIONS_DATABASE_URL_REQUIRED');
  let url:URL;try{url=new URL(raw);}catch{throw new OperationsError('OPERATIONS_DATABASE_URL_INVALID');}
  if(url.pathname!=='/'+database)throw new OperationsError('DATABASE_TARGET_MISMATCH');
  if(['127.0.0.1','[::1]'].includes(url.hostname)) {
    if(!['postgres:','postgresql:'].includes(url.protocol) || url.search || url.hash || !url.username || !url.password)throw new OperationsError('OPERATIONS_DATABASE_URL_INVALID');
    const client=new pg.Client({connectionString:url.href,connectionTimeoutMillis:10000,statement_timeout:30000});client.on('error',()=>{});await client.connect();return client;
  }
  return (await connectNeon(parseNeonInput(raw))).client;
}
async function rehearsal(file:string,key:Buffer,keyFile:string) {
  const archive=await privateFile(file,64*1024*1024+36);
  if(archive===keyFile)throw new OperationsError('SEPARATE_BACKUP_KEY_REQUIRED');
  const bytes=await readFile(archive),snapshot=decryptSnapshot(bytes,key),directory=await privateDirectory('restore-rehearsals');
  const socket=createServer();await new Promise<void>(done=>socket.listen(0,'127.0.0.1',done));const port=(socket.address() as {port:number}).port;await new Promise<void>(done=>socket.close(()=>done()));
  const cluster=new LocalPostgres({databaseDir:join(directory,'postgres'),port,user:'sune_restore_operator',password:randomBytes(24).toString('hex'),persistent:true,createPostgresUser:false,authMethod:'scram-sha-256',postgresFlags:['-h','127.0.0.1'],initdbFlags:['--encoding=UTF8','--locale=C'],onLog:()=>{},onError:()=>{}});
  let client:pg.Client|undefined;
  // The embedded runtime installs a beforeExit hook that can force exit while
  // an async cleanup promise is still settling. Keep CLI cleanup alive explicitly.
  const keepAlive=setInterval(()=>{},1000);
  try {
    await cluster.initialise();await cluster.start();const database='sune_restore_'+randomUUID().replaceAll('-','');await cluster.createDatabase(database);
    client=cluster.getPgClient(database,'127.0.0.1');client.on('error',()=>{});await client.connect();
    const proof={event:'sune.backup.rehearsed',archiveSha256:backupChecksum(bytes),...await restoreSnapshot(client,snapshot,database)};
    await save(join(directory,'verification.json'),JSON.stringify(proof,null,2));return proof;
  }finally{try{await client?.end().catch(()=>{});await cluster.stop();}finally{clearInterval(keepAlive);}}
}
export async function main(args:string[]) {
  const options=parseOperationsArgs(args);
  if(options.mode==='help'){console.log('Sune operator CLI: key-init | backup --database NAME | rehearse --file PATH | status --database NAME | maintenance --database NAME [--apply] [--batch 1..1000] | roles --database NAME');return;}
  if(options.mode==='key-init') {
    const directory=await privateDirectory('backup-keys'),file=join(directory,'key.private.json');
    await save(file,JSON.stringify({format:'sune-backup-key/1',key:randomBytes(32).toString('base64')}));
    console.log(JSON.stringify({event:'sune.backup.key-created',keyFile:relative(root,file),keyContentsOmitted:true}));return;
  }
  const env=await values();
  if(options.mode==='rehearse') {const value=await keyFromEnv(env);console.log(JSON.stringify(await rehearsal(options.file!,value.key,value.path)));return;}
  const client=await connection(env.SUNE_OPS_DATABASE_URL,options.database!);
  try {
    if(options.mode==='backup') {
      if(options.database==='sune_production')await assertProductionBackupIdentity(client,options.database);
      const value=await keyFromEnv(env),snapshot=await captureSnapshot(client,options.database!),bytes=encryptSnapshot(snapshot,value.key);
      const directory=await privateDirectory('backups'),file=join(directory,'application.sune-backup');await save(file,bytes);
      console.log(JSON.stringify({event:'sune.backup.captured',sourceDatabase:snapshot.sourceDatabase,capturedAt:snapshot.capturedAt,archiveFile:relative(root,file),archiveSha256:backupChecksum(bytes),tables:snapshot.tables.length,migrations:snapshot.history.length,encrypted:true,restoreVerified:false}));
    }else if(options.mode==='status')console.log(JSON.stringify(await operationsStatus(client,options.database!)));
    else if(options.mode==='maintenance')console.log(JSON.stringify(await maintenanceRun(client,options.database!,options.apply,options.batch)));
    else if(options.mode==='roles'){await grantOperationsPrivileges(client,options.database!);console.log(JSON.stringify({event:'sune.operations.roles-granted',runtimeUnchanged:true}));}
  }finally{await client.end();}
}
if(process.argv[1] && pathToFileURL(resolve(process.argv[1])).href===import.meta.url) {
  // The embedded Postgres dependency registers a beforeExit hook. Keep the CLI
  // alive until connection cleanup and the error/result handler have completed.
  const keepAlive=setInterval(()=>{},1000);
  main(process.argv.slice(2)).catch(async error=>{
    const message=JSON.stringify({error:error instanceof OperationsError?error.code:'OPERATIONS_COMMAND_FAILED',secretDetailsOmitted:true})+'\n';
    // main has already awaited its connection/cluster cleanup. Flush the safe
    // error before explicit failure: the dependency's beforeExit hook forces 0.
    await new Promise<void>(done=>process.stderr.write(message,()=>done()));
    process.exit(1);
  }).finally(()=>clearInterval(keepAlive));
}
