import { readFile,lstat,realpath,open,rename,unlink } from 'node:fs/promises';
import { parseEnv,promisify } from 'node:util';
import { randomBytes,randomUUID } from 'node:crypto';
import { fileURLToPath,pathToFileURL } from 'node:url';
import { join,resolve,dirname } from 'node:path';
import { execFile } from 'node:child_process';
import type pg from 'pg';
import { connectNeon,parseNeonInput,migrateNeon,inventory,SetupError } from './neon-setup.js';
import { releaseTarget,validateTarget,validateSchemaPreflight,ReleaseTargetError,type ReleaseTarget } from './release-target.js';
import { migrationManifest } from '../src/migrate.js';
import { grantRuntimePrivileges } from '../src/runtime-privileges.js';

export class ReleaseDatabaseError extends Error {constructor(readonly code:string){super(code);}}
const refuse=(code:string):never=>{throw new ReleaseDatabaseError(code);};
const lock=581204306,runFile=promisify(execFile),passwordPattern=/^[A-Za-z0-9_-]{43}$/;
function stagingTarget(input:ReleaseTarget){const target=validateTarget(input);if(target.environment!=='staging')refuse('RELEASE_DATABASE_STAGING_ONLY');return target;}
export function parseReleaseDatabaseArgs(args:string[]){
  let environment:string|undefined,database:string|undefined,prepare=false;const seen=new Set<string>();
  for(let index=0;index<args.length;index++){
    const flag=args[index]!;if(seen.has(flag))refuse('RELEASE_DATABASE_USAGE');seen.add(flag);
    if(flag==='--prepare'){prepare=true;continue;}
    const value=args[++index];if(!value || value.startsWith('--'))refuse('RELEASE_DATABASE_USAGE');
    if(flag==='--environment')environment=value;else if(flag==='--database')database=value;else refuse('RELEASE_DATABASE_USAGE');
  }
  if(!prepare || !environment || !database)refuse('RELEASE_DATABASE_USAGE');
  const target=stagingTarget(releaseTarget(environment));if(database!==target.database)refuse('RELEASE_DATABASE_TARGET_MISMATCH');return {target};
}
async function roleState(client:pg.Client,role:string){
  return (await client.query('SELECT oid,rolcanlogin,rolsuper,rolcreatedb,rolcreaterole,rolbypassrls,rolreplication FROM pg_roles WHERE rolname=$1',[role])).rows[0];
}
async function assertRoleSafe(client:pg.Client,role:string){
  const found=await roleState(client,role);
  if(!found || !found.rolcanlogin || found.rolsuper || found.rolcreatedb || found.rolcreaterole || found.rolbypassrls || found.rolreplication)refuse('RELEASE_DATABASE_UNSAFE_RUNTIME_ROLE');
  if((await client.query('SELECT 1 FROM pg_auth_members WHERE member=$1 UNION ALL SELECT 1 FROM pg_database WHERE datdba=$1 LIMIT 1',[found.oid])).rowCount)refuse('RELEASE_DATABASE_UNSAFE_RUNTIME_ROLE');
}
async function assertNotOwner(client:pg.Client,role:string){
  const unsafe=(await client.query("SELECT EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND pg_has_role($1,c.relowner,'USAGE')) OR EXISTS(SELECT 1 FROM pg_namespace n WHERE n.nspname='public' AND pg_has_role($1,n.nspowner,'USAGE')) OR has_schema_privilege($1,'public','CREATE') OR has_database_privilege($1,current_database(),'CREATE') AS unsafe",[role])).rows[0].unsafe;
  if(unsafe)refuse('RELEASE_DATABASE_UNSAFE_RUNTIME_ROLE');
}
type PrepareDependencies={existingPassword?:string;persistPassword(password:string):Promise<void>;connectDatabase(database:string):Promise<pg.Client>};
// Explicit dependency injection is for owned loopback tests. The guarded CLI
// below always uses direct verified-Neon connections and has no test bypass flag.
export async function prepareStagingDatabase(control:pg.Client,input:ReleaseTarget,dependencies:PrepareDependencies){
  const target=stagingTarget(input);
  if(dependencies.existingPassword!==undefined && !passwordPattern.test(dependencies.existingPassword))refuse('RELEASE_DATABASE_CREDENTIAL_INVALID');
  const acquired=(await control.query('SELECT pg_try_advisory_lock($1) acquired',[lock])).rows[0].acquired;
  if(!acquired)refuse('RELEASE_DATABASE_PREPARE_BUSY');
  let client:pg.Client|undefined;
  try{
    const existing=await roleState(control,target.runtimeRole);
    if(existing && !dependencies.existingPassword)refuse('RELEASE_DATABASE_CREDENTIAL_OWNERSHIP_REQUIRED');
    if(existing)await assertRoleSafe(control,target.runtimeRole);
    if(!(await control.query('SELECT 1 FROM pg_database WHERE datname=$1',[target.database])).rowCount)await control.query('CREATE DATABASE "sune_staging"');
    client=await dependencies.connectDatabase(target.database);
    const manifest=await migrationManifest(),before=await inventory(client);
    const applied=before.relations.some(row=>row.schema==='public' && row.name==='schema_migrations')?
      (await client.query('SELECT name,checksum FROM public.schema_migrations ORDER BY name')).rows:[];
    validateSchemaPreflight(target,before,applied,manifest,{allowEmpty:true});
    if(existing)await assertNotOwner(client,target.runtimeRole);
    const password=dependencies.existingPassword ?? randomBytes(32).toString('base64url');
    // Persist BEFORE CREATE ROLE: interruption cannot leave a new role whose
    // password was never saved. Existing roles are never silently rotated.
    await dependencies.persistPassword(password);
    if(!existing){
      const sql=(await control.query("SELECT format('CREATE ROLE %I LOGIN PASSWORD %L NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS NOREPLICATION NOINHERIT', $1::text,$2::text) statement",[target.runtimeRole,password])).rows[0].statement;
      await control.query(sql);
    }
    await assertRoleSafe(control,target.runtimeRole);
    const migrated=await migrateNeon(client,target.database);
    await client.query('BEGIN');
    try{
      await client.query('REVOKE ALL ON DATABASE "sune_staging" FROM PUBLIC');
      await client.query('GRANT CONNECT ON DATABASE "sune_staging" TO "sune_runtime_staging"');
      await client.query('REVOKE ALL ON SCHEMA public FROM PUBLIC');
      await grantRuntimePrivileges(client,target.runtimeRole);await assertNotOwner(client,target.runtimeRole);
      const unsafe=(await client.query("SELECT has_table_privilege($1,'public.audit_events','UPDATE,DELETE') OR has_table_privilege($1,'public.schema_migrations','INSERT,UPDATE,DELETE') AS unsafe",[target.runtimeRole])).rows[0].unsafe;
      if(unsafe)refuse('RELEASE_DATABASE_UNSAFE_RUNTIME_ROLE');
      await client.query('COMMIT');
    }catch(error){await client.query('ROLLBACK');throw error;}
    const schema=validateSchemaPreflight(target,await inventory(client),(await client.query('SELECT name,checksum FROM schema_migrations ORDER BY name')).rows,manifest,{expectedMigrationCount:manifest.length});
    return {event:'sune.staging.database-prepared',environment:target.environment,database:target.database,role:target.runtimeRole,
      migrationCount:schema.migrationCount,tableCount:migrated.publicTableCount,postgresMajor:schema.postgresMajor,fixturesSeeded:false};
  }finally{await client?.end().catch(()=>{});await control.query('SELECT pg_advisory_unlock($1)',[lock]).catch(()=>{});}
}
function key(value:string|undefined){
  if(value!==undefined && value!==''){const bytes=Buffer.from(value,'base64');if(bytes.length!==32 || bytes.toString('base64')!==value)refuse('RELEASE_DATABASE_SIGNING_KEY_INVALID');return value;}
  return randomBytes(32).toString('base64');
}
export function stagingValues(existing:Record<string,string|undefined>,runtimeUrl:string){
  const target=releaseTarget('staging'),url=new URL(runtimeUrl);
  if(url.pathname!=='/'+target.database || decodeURIComponent(url.username)!==target.runtimeRole)refuse('RELEASE_DATABASE_TARGET_MISMATCH');
  if(existing.PUBLIC_ORIGIN && existing.PUBLIC_ORIGIN!==target.origin)refuse('RELEASE_DATABASE_TARGET_MISMATCH');
  const cursor=key(existing.CURSOR_SIGNING_KEY),flow=key(existing.OIDC_FLOW_KEY);if(cursor===flow)refuse('RELEASE_DATABASE_SIGNING_KEY_REUSED');
  return {...existing,NEON_RUNTIME_URL:url.href,RUNTIME_PASSWORD:decodeURIComponent(url.password),PUBLIC_ORIGIN:target.origin,
    CURSOR_SIGNING_KEY:cursor,OIDC_FLOW_KEY:flow,DISCORD_CLIENT_ID:existing.DISCORD_CLIENT_ID ?? '',DISCORD_CLIENT_SECRET:existing.DISCORD_CLIENT_SECRET ?? ''};
}
async function stagingFile(root:string){
  const base=await realpath(root),file=join(base,'.env.staging');
  try{const info=await lstat(file);if(!info.isFile() || info.isSymbolicLink() || info.size>32768 || dirname(await realpath(file))!==base)refuse('RELEASE_DATABASE_PRIVATE_FILE_REQUIRED');}
  catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;}
  return file;
}
async function readStagingEnvironment(root:string):Promise<Record<string,string|undefined>>{
  const file=await stagingFile(root);
  try{return parseEnv(await readFile(file,'utf8'));}catch(error){if((error as NodeJS.ErrnoException).code==='ENOENT')return {};throw error;}
}
export async function saveStagingEnvironment(root:string,values:Record<string,string|undefined>){
  const file=await stagingFile(root),temporary=join(dirname(file),'.env.staging.'+randomUUID()+'.tmp');
  const handle=await open(temporary,'wx',0o600);
  try{
    // A fresh empty file receives its exact private ACL before any secret bytes.
    if(process.platform==='win32'){
      const identity=(await runFile('whoami.exe',[],{windowsHide:true})).stdout.trim();if(!identity)refuse('RELEASE_DATABASE_PRIVATE_FILE_REQUIRED');
      await runFile('icacls.exe',[temporary,'/inheritance:r','/grant:r',identity+':F','*S-1-5-18:F','*S-1-5-32-544:F'],{windowsHide:true});
    }
    await handle.writeFile(Object.entries(values).filter(([,value])=>value!==undefined).map(([name,value])=>`${name}=${JSON.stringify(value)}`).join('\n')+'\n');await handle.sync();
  }catch(error){await handle.close();await unlink(temporary).catch(()=>{});throw error;}
  await handle.close();await stagingFile(root);await rename(temporary,file);
}
export async function saveStagingRuntime(root:string,runtimeUrl:string){
  // The user may fill Discord credentials while database preparation awaits I/O.
  // Read current values here, never merge from main's earlier credential snapshot.
  const existing=await readStagingEnvironment(root),password=decodeURIComponent(new URL(runtimeUrl).password);
  if(existing.RUNTIME_PASSWORD && existing.RUNTIME_PASSWORD!==password)refuse('RELEASE_DATABASE_CREDENTIAL_CHANGED');
  const values=stagingValues(existing,runtimeUrl);await saveStagingEnvironment(root,values);return values;
}
export async function main(args:string[]){
  const {target}=parseReleaseDatabaseArgs(args),root=fileURLToPath(new URL('../../',import.meta.url));
  const setup=parseEnv(await readFile(join(root,'.env.setup'),'utf8')),input=parseNeonInput(setup.NEON_DATABASE_URL);
  const existing=await readStagingEnvironment(root);
  const adminUrl=new URL(input.connectionString);adminUrl.pathname='/'+target.database;
  let preparedValues:Record<string,string|undefined>|undefined;
  const control=await connectNeon(input);
  try{
    const proof=await prepareStagingDatabase(control.client,target,{
      ...(existing.RUNTIME_PASSWORD?{existingPassword:existing.RUNTIME_PASSWORD}:{}),
      persistPassword:async password=>{const url=new URL(adminUrl);url.username=target.runtimeRole;url.password=password;preparedValues=await saveStagingRuntime(root,url.href);},
      connectDatabase:async()=> (await connectNeon({...input,connectionString:adminUrl.href})).client
    });
    const runtime=await connectNeon(parseNeonInput(preparedValues!.NEON_RUNTIME_URL));
    try{const row=(await runtime.client.query('SELECT current_database() database,current_user role')).rows[0];if(row.database!==target.database || row.role!==target.runtimeRole)refuse('RELEASE_DATABASE_TARGET_MISMATCH');}finally{await runtime.client.end();}
    console.log(JSON.stringify({...proof,credentialFile:'.env.staging',discordConfigured:Boolean(preparedValues!.DISCORD_CLIENT_ID && preparedValues!.DISCORD_CLIENT_SECRET),secretDetailsOmitted:true}));
  }finally{await control.client.end();}
}
if(process.argv[1] && pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  main(process.argv.slice(2)).catch(error=>{const code=error instanceof ReleaseDatabaseError || error instanceof ReleaseTargetError || error instanceof SetupError?error.code:'RELEASE_DATABASE_PREPARE_FAILED';
    console.error(JSON.stringify({error:code,secretDetailsOmitted:true}));process.exitCode=1;});
}
