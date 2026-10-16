import { readFile,lstat,realpath,mkdir,open,rename,unlink,chmod } from 'node:fs/promises';
import { parseEnv,promisify } from 'node:util';
import { randomBytes,randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { fileURLToPath,pathToFileURL } from 'node:url';
import { join,resolve,dirname,isAbsolute } from 'node:path';
import type pg from 'pg';
import { connectNeon,parseNeonInput,SetupError } from './neon-setup.js';
import { releaseTarget,validateTarget,ReleaseTargetError,type ReleaseTarget } from './release-target.js';
import { OperationsError,supportedSchema } from './ops-schema.js';
import { assertOperationsRole,grantOperationsPrivileges } from './operations-privileges.js';
import { operationsStatus } from './maintenance.js';

export const stagingOperatorLogin='sune_ops_staging_reader',stagingOperatorProfile='sune_backup_reader';
const lock=581204307,passwordPattern=/^[A-Za-z0-9_-]{43}$/,runFile=promisify(execFile);
export class StagingOperationsError extends Error {constructor(readonly code:string){super(code);}}
const refuse=(code:string):never=>{throw new StagingOperationsError(code);};
function stagingTarget(input:ReleaseTarget) {
  const target=validateTarget(input);if(target.environment!=='staging')refuse('STAGING_OPERATIONS_STAGING_ONLY');return target;
}
export function parseStagingOperationsArgs(args:string[]) {
  if(args.length!==3 || args[0]!=='--environment' || args[1]!=='staging' || args[2]!=='--prepare')refuse('STAGING_OPERATIONS_USAGE');
  return releaseTarget('staging');
}
async function roleState(client:pg.Client,role:string) {
  return (await client.query('SELECT oid,rolcanlogin,rolinherit,rolsuper,rolcreatedb,rolcreaterole,rolbypassrls,rolreplication FROM pg_roles WHERE rolname=$1',[role])).rows[0];
}
async function safeExistingRole(client:pg.Client,role:string,login:boolean) {
  const found=await roleState(client,role);if(!found)return;
  if(found.rolcanlogin!==login || (login && !found.rolinherit) || found.rolsuper || found.rolcreatedb || found.rolcreaterole || found.rolbypassrls || found.rolreplication)refuse('STAGING_OPERATIONS_UNSAFE_ROLE');
  const parents=(await client.query("SELECT r.rolname,p.admin_option,pg_has_role($1::oid,p.roleid,'USAGE') inherited FROM pg_auth_members p JOIN pg_roles r ON r.oid=p.roleid WHERE p.member=$1",[found.oid])).rows;
  if(parents.some(p=>!login || p.rolname!==stagingOperatorProfile || p.admin_option || !p.inherited))refuse('STAGING_OPERATIONS_UNSAFE_ROLE');
  const ownership=(await client.query("SELECT EXISTS(SELECT 1 FROM pg_shdepend WHERE refclassid='pg_authid'::regclass AND refobjid=$1 AND deptype='o') AS unsafe",[found.oid])).rows[0].unsafe;
  if(ownership)refuse('STAGING_OPERATIONS_UNSAFE_ROLE');
  const broad=(await client.query("SELECT has_schema_privilege($1,'public','CREATE') OR has_database_privilege($1,current_database(),'CREATE') OR has_sequence_privilege($1,'public.console_entries_sequence_seq','USAGE,UPDATE') AS unsafe",[role])).rows[0].unsafe;
  if(broad)refuse('STAGING_OPERATIONS_UNSAFE_ROLE');
}
async function assertProductionDisconnected(client:pg.Client) {
  const allowed=(await client.query("SELECT has_database_privilege($1,oid,'CONNECT') AS allowed FROM pg_database WHERE datname='sune_production'",[stagingOperatorLogin])).rows[0]?.allowed;
  if(allowed)refuse('STAGING_OPERATIONS_PRODUCTION_ACCESS_REFUSED');
}
type Dependencies={existingPassword?:string;persistPassword(password:string):Promise<void>;connectOperator(password:string):Promise<pg.Client>};
// Dependency injection permits isolated loopback tests. The CLI below always uses verified direct Neon TLS.
export async function prepareStagingOperations(admin:pg.Client,input:ReleaseTarget,dependencies:Dependencies) {
  const target=stagingTarget(input);
  if(dependencies.existingPassword!==undefined && !passwordPattern.test(dependencies.existingPassword))refuse('STAGING_OPERATIONS_CREDENTIAL_INVALID');
  const schema=await supportedSchema(admin,target.database);
  if(schema.history.length!==schema.manifest.length)refuse('STAGING_OPERATIONS_SCHEMA_NOT_CURRENT');
  if(!(await admin.query('SELECT pg_try_advisory_lock($1) AS acquired',[lock])).rows[0].acquired)refuse('STAGING_OPERATIONS_BUSY');
  let operator:pg.Client|undefined;
  try {
    const existing=await roleState(admin,stagingOperatorLogin);
    if(existing && !dependencies.existingPassword)refuse('STAGING_OPERATIONS_CREDENTIAL_OWNERSHIP_REQUIRED');
    for(const role of [stagingOperatorProfile,'sune_maintenance'])await safeExistingRole(admin,role,false);
    await safeExistingRole(admin,stagingOperatorLogin,true);
    const password=dependencies.existingPassword ?? randomBytes(32).toString('base64url');
    // Confirm a saved credential authenticates the already-existing LOGIN before changing any roles or ACLs.
    if(existing) {
      operator=await dependencies.connectOperator(password);
      const identity=(await operator.query('SELECT current_database() database,current_user name')).rows[0];
      if(identity.database!==target.database || identity.name!==stagingOperatorLogin)refuse('STAGING_OPERATIONS_IDENTITY_MISMATCH');
      await assertOperationsRole(operator,stagingOperatorProfile,schema.tables);
      await assertProductionDisconnected(operator);
      await operator.end();operator=undefined;
    }
    // Durable private persistence comes first: interruption must not orphan an unknown password.
    await dependencies.persistPassword(password);
    await admin.query('BEGIN');
    try {
      for(const role of [stagingOperatorProfile,'sune_maintenance']) {
        if(!(await roleState(admin,role)))await admin.query((await admin.query("SELECT format('CREATE ROLE %I NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS NOREPLICATION',$1::text) sql",[role])).rows[0].sql);
      }
      if(!existing)await admin.query((await admin.query("SELECT format('CREATE ROLE %I LOGIN INHERIT PASSWORD %L NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS NOREPLICATION',$1::text,$2::text) sql",[stagingOperatorLogin,password])).rows[0].sql);
      await admin.query('GRANT sune_backup_reader TO sune_ops_staging_reader');
      // CONNECT belongs to the environment-specific LOGIN, never the shared global reader group.
      await admin.query('GRANT CONNECT ON DATABASE sune_staging TO sune_ops_staging_reader');
      await safeExistingRole(admin,stagingOperatorLogin,true);await assertProductionDisconnected(admin);
      await admin.query('COMMIT');
    }catch(error){await admin.query('ROLLBACK');throw error;}
    // This helper owns BEGIN/COMMIT. Keep it outside the role-creation transaction.
    await grantOperationsPrivileges(admin,target.database);
    operator=await dependencies.connectOperator(password);
    const identity=(await operator.query('SELECT current_database() database,current_user name')).rows[0];
    if(identity.database!==target.database || identity.name!==stagingOperatorLogin)refuse('STAGING_OPERATIONS_IDENTITY_MISMATCH');
    await assertOperationsRole(operator,stagingOperatorProfile,schema.tables);
    const status=await operationsStatus(operator,target.database);
    return {event:'sune.staging.operations-prepared',environment:'staging',database:target.database,login:stagingOperatorLogin,
      profile:stagingOperatorProfile,retentionApply:false,deployReady:true,migrationCount:schema.history.length,tableCount:schema.tables.length,
      status:status.status,counts:status.counts,secretDetailsOmitted:true};
  }finally{await operator?.end().catch(()=>{});await admin.query('SELECT pg_advisory_unlock($1)',[lock]).catch(()=>{});}
}
async function privateDirectory(root:string) {
  const base=await realpath(root);let parent=base;
  for(const name of ['.local','releases']) {
    const directory=join(parent,name);await mkdir(directory,{recursive:true,mode:0o700});
    const info=await lstat(directory);if(!info.isDirectory() || info.isSymbolicLink() || dirname(await realpath(directory))!==parent)refuse('STAGING_OPERATIONS_PRIVATE_PATH_REQUIRED');
    parent=await realpath(directory);
  }
  if(process.platform!=='win32')await chmod(parent,0o700);
  return parent;
}
async function existingPrivateFile(path:string) {
  try {
    const info=await lstat(path);if(!info.isFile() || info.isSymbolicLink() || info.size>32768 || dirname(await realpath(path))!==await realpath(dirname(path)))refuse('STAGING_OPERATIONS_PRIVATE_PATH_REQUIRED');
    return await readFile(path,'utf8');
  }catch(error){if((error as NodeJS.ErrnoException).code==='ENOENT')return undefined;throw error;}
}
async function atomicPrivateFile(path:string,content:string) {
  await existingPrivateFile(path);
  const temporary=path+'.'+randomUUID()+'.tmp',handle=await open(temporary,'wx',0o600);
  try {
    // ACL is set while the fresh file is EMPTY, before writing any secret bytes.
    if(process.platform==='win32') {
      const identity=(await runFile('whoami.exe',[],{windowsHide:true})).stdout.trim();if(!identity)refuse('STAGING_OPERATIONS_PRIVATE_PATH_REQUIRED');
      await runFile('icacls.exe',[temporary,'/inheritance:r','/grant:r',identity+':F','*S-1-5-18:F','*S-1-5-32-544:F'],{windowsHide:true});
    }
    await handle.writeFile(content);await handle.sync();await handle.close();await rename(temporary,path);
  }catch(error){await handle.close().catch(()=>{});await unlink(temporary).catch(()=>{});throw error;}
}
function operatorUrl(raw:string) {
  let url:URL;try{url=new URL(parseNeonInput(raw).connectionString);}catch{return refuse('STAGING_OPERATIONS_DATABASE_URL_INVALID');}
  if(decodeURIComponent(url.pathname.slice(1))!=='sune_staging' || decodeURIComponent(url.username)!==stagingOperatorLogin ||
    !passwordPattern.test(decodeURIComponent(url.password)))refuse('STAGING_OPERATIONS_DATABASE_URL_INVALID');
  url.search='?sslmode=verify-full';return url;
}
function ownedValues(raw:string) {
  const values=parseEnv(raw),names=Object.keys(values);
  if(names.length!==3 || names.some(name=>!['OPERATOR_PASSWORD','OPERATIONS_DATABASE_URL','SUNE_OPS_DATABASE_URL'].includes(name)) ||
    !values.OPERATOR_PASSWORD || !passwordPattern.test(values.OPERATOR_PASSWORD) || !values.OPERATIONS_DATABASE_URL ||
    values.OPERATIONS_DATABASE_URL!==values.SUNE_OPS_DATABASE_URL)refuse('STAGING_OPERATIONS_CREDENTIAL_FILE_INVALID');
  const url=operatorUrl(values.OPERATIONS_DATABASE_URL!);
  if(decodeURIComponent(url.password)!==values.OPERATOR_PASSWORD)refuse('STAGING_OPERATIONS_CREDENTIAL_FILE_INVALID');
  return values;
}
export async function saveStagingOperationsEnvironment(root:string,rawUrl:string) {
  const url=operatorUrl(rawUrl),directory=await privateDirectory(root),path=join(directory,'staging-operations.env');
  const prior=await existingPrivateFile(path);
  if(prior!==undefined && ownedValues(prior).OPERATIONS_DATABASE_URL!==url.href)refuse('STAGING_OPERATIONS_CREDENTIAL_CHANGED');
  const values={OPERATOR_PASSWORD:decodeURIComponent(url.password),OPERATIONS_DATABASE_URL:url.href,SUNE_OPS_DATABASE_URL:url.href};
  await atomicPrivateFile(path,Object.entries(values).map(([name,value])=>name+'='+JSON.stringify(value)).join('\n')+'\n');return values;
}
export function stagingOperationsConfig(backendRoot:string) {
  if(!isAbsolute(backendRoot))refuse('STAGING_OPERATIONS_PRIVATE_PATH_REQUIRED');
  return {$schema:join(backendRoot,'node_modules/wrangler/config-schema.json'),name:'sune-operations-staging',main:join(backendRoot,'src/operations-worker.ts'),
    compatibility_date:'2026-10-01',compatibility_flags:['nodejs_compat'],build:{cwd:backendRoot,command:'npm run build && node scripts/build-operations-manifest.mjs'},
    workers_dev:false,preview_urls:false,routes:[],triggers:{crons:['*/5 * * * *']},account_id:'320f3c2e55679a048ddf74d8b2b95bd3',
    vars:{OPERATIONS_ENABLED:'true',OPERATIONS_DATABASE:'sune_staging',OPERATIONS_ROLE:stagingOperatorProfile,OPERATIONS_RETENTION_APPLY:'false',
      OPERATIONS_BATCH:'100',OPERATIONS_DEADLINE_MS:'30000'},observability:{enabled:true}};
}
export async function saveStagingOperationsArtifacts(root:string,rawUrl:string) {
  const url=operatorUrl(rawUrl),directory=await privateDirectory(root),prior=await existingPrivateFile(join(directory,'staging-operations.env'));
  if(prior===undefined || ownedValues(prior).OPERATIONS_DATABASE_URL!==url.href)refuse('STAGING_OPERATIONS_CREDENTIAL_OWNERSHIP_REQUIRED');
  await atomicPrivateFile(join(directory,'staging-operations-secrets.json'),JSON.stringify({OPERATIONS_DATABASE_URL:url.href},null,2)+'\n');
  await atomicPrivateFile(join(directory,'staging-operations.wrangler.jsonc'),JSON.stringify(stagingOperationsConfig(await realpath(root)),null,2)+'\n');
}
export async function main(args:string[]) {
  const target=parseStagingOperationsArgs(args),root=fileURLToPath(new URL('../../',import.meta.url));
  const setup=parseEnv(await readFile(join(root,'.env.setup'),'utf8')),input=parseNeonInput(setup.NEON_DATABASE_URL),adminUrl=new URL(input.connectionString);
  adminUrl.pathname='/'+target.database;
  const directory=await privateDirectory(root),raw=await existingPrivateFile(join(directory,'staging-operations.env')),existing=raw===undefined?undefined:ownedValues(raw);
  if(existing && new URL(existing.OPERATIONS_DATABASE_URL!).hostname!==adminUrl.hostname)refuse('STAGING_OPERATIONS_CREDENTIAL_TARGET_MISMATCH');
  const connection=await connectNeon({...input,connectionString:adminUrl.href});let preparedUrl:string|undefined;
  try {
    const proof=await prepareStagingOperations(connection.client,target,{
      ...(existing?{existingPassword:existing.OPERATOR_PASSWORD!}:{}),
      persistPassword:async password=>{const url=new URL(adminUrl);url.username=stagingOperatorLogin;url.password=password;preparedUrl=url.href;await saveStagingOperationsEnvironment(root,url.href);},
      connectOperator:async password=>{const url=new URL(adminUrl);url.username=stagingOperatorLogin;url.password=password;return (await connectNeon(parseNeonInput(url.href))).client;}
    });
    await saveStagingOperationsArtifacts(root,preparedUrl!);
    console.log(JSON.stringify({...proof,credentialFile:'.local/releases/staging-operations.env',configFile:'.local/releases/staging-operations.wrangler.jsonc',
      secretsFile:'.local/releases/staging-operations-secrets.json',deployed:false}));
  }finally{await connection.client.end();}
}
if(process.argv[1] && pathToFileURL(resolve(process.argv[1])).href===import.meta.url) {
  main(process.argv.slice(2)).catch(error=>{
    const code=error instanceof StagingOperationsError || error instanceof OperationsError || error instanceof SetupError || error instanceof ReleaseTargetError?error.code:'STAGING_OPERATIONS_PREPARE_FAILED';
    console.error(JSON.stringify({error:code,secretDetailsOmitted:true}));process.exitCode=1;
  });
}
