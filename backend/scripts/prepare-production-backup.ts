import { readFile,lstat,realpath,mkdir,open,rename,unlink,chmod } from 'node:fs/promises';
import { parseEnv,promisify } from 'node:util';
import { randomBytes,randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { fileURLToPath,pathToFileURL } from 'node:url';
import { join,resolve,dirname } from 'node:path';
import type pg from 'pg';
import { connectNeon,parseNeonInput,SetupError } from './neon-setup.js';
import { releaseTarget,validateTarget,ReleaseTargetError,type ReleaseTarget } from './release-target.js';
import { OperationsError,supportedSchema } from './ops-schema.js';
import { assertProductionBackupIdentity,productionBackupLogin,productionBackupProfile } from './production-backup-identity.js';

const lock=581204308,passwordPattern=/^[A-Za-z0-9_-]{43}$/,runFile=promisify(execFile);
const stagingLogin='sune_ops_staging_reader';
export class ProductionBackupPreparationError extends Error {constructor(readonly code:string){super(code);}}
const refuse=(code:string):never=>{throw new ProductionBackupPreparationError(code);};
function productionTarget(input:ReleaseTarget) {
  const target=validateTarget(input);if(target!==releaseTarget('production'))refuse('PRODUCTION_BACKUP_PRODUCTION_ONLY');return target;
}
export function parseProductionBackupArgs(args:string[]) {
  if(args.length!==3 || args[0]!=='--environment' || args[1]!=='production' || args[2]!=='--prepare')refuse('PRODUCTION_BACKUP_USAGE');
  return releaseTarget('production');
}
async function roleState(client:pg.Client,role:string) {
  return (await client.query('SELECT oid,rolcanlogin,rolinherit,rolsuper,rolcreatedb,rolcreaterole,rolbypassrls,rolreplication FROM pg_roles WHERE rolname=$1',[role])).rows[0];
}
// Unlike final identity validation this permits missing SELECT grants, so a
// previously persisted, partially prepared LOGIN can finish without rotation.
async function safeExistingRole(client:pg.Client,role:string,login:boolean,tables:string[]) {
  const found=await roleState(client,role);if(!found)return;
  if(found.rolcanlogin!==login || !found.rolinherit || found.rolsuper || found.rolcreatedb || found.rolcreaterole || found.rolbypassrls || found.rolreplication)refuse('PRODUCTION_BACKUP_UNSAFE_ROLE');
  const parents=(await client.query("SELECT r.rolname,p.admin_option,pg_has_role($1::oid,p.roleid,'USAGE') inherited FROM pg_auth_members p JOIN pg_roles r ON r.oid=p.roleid WHERE p.member=$1",[found.oid])).rows;
  if(parents.some(p=>!login || p.rolname!==productionBackupProfile || p.admin_option || !p.inherited))refuse('PRODUCTION_BACKUP_UNSAFE_ROLE');
  const ownership=(await client.query("SELECT EXISTS(SELECT 1 FROM pg_shdepend WHERE refclassid='pg_authid'::regclass AND refobjid=$1 AND deptype='o') OR EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND pg_has_role($1::oid,c.relowner,'USAGE')) OR EXISTS(SELECT 1 FROM pg_namespace n WHERE n.nspname='public' AND pg_has_role($1::oid,n.nspowner,'USAGE')) OR EXISTS(SELECT 1 FROM pg_database d WHERE d.datname=current_database() AND pg_has_role($1::oid,d.datdba,'USAGE')) AS unsafe",[found.oid])).rows[0].unsafe;
  const broad=(await client.query("SELECT has_schema_privilege($1,'public','CREATE') OR has_database_privilege($1,current_database(),'CREATE') OR has_sequence_privilege($1,'public.console_entries_sequence_seq','USAGE,UPDATE') AS unsafe",[role])).rows[0].unsafe;
  const write=(await client.query("SELECT EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname=ANY($2::text[]) AND (has_table_privilege($1,c.oid,'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') OR has_any_column_privilege($1,c.oid,'INSERT,UPDATE,REFERENCES'))) AS unsafe",[role,tables])).rows[0].unsafe;
  if(ownership || broad || write)refuse('PRODUCTION_BACKUP_UNSAFE_ROLE');
}
async function assertEnvironmentIsolation(client:pg.Client) {
  // Do not repair cross-environment grants: the shared group may already have
  // legitimate staging reads. Refuse unsafe CONNECT without changing staging.
  const unsafe=(await client.query(`SELECT
    EXISTS(SELECT 1 FROM pg_database d,aclexplode(coalesce(d.datacl,acldefault('d',d.datdba))) a
      WHERE d.datname IN ('sune_production','sune_staging') AND a.grantee=0 AND a.privilege_type='CONNECT')
    OR EXISTS(SELECT 1 FROM pg_database d JOIN pg_roles r ON r.rolname=ANY($1::text[])
      WHERE d.datname='sune_production' AND has_database_privilege(r.oid,d.oid,'CONNECT'))
    OR EXISTS(SELECT 1 FROM pg_database d JOIN pg_roles r ON r.rolname=ANY($2::text[])
      WHERE d.datname='sune_staging' AND has_database_privilege(r.oid,d.oid,'CONNECT')) AS unsafe`,
    [[productionBackupProfile,stagingLogin],[productionBackupLogin,productionBackupProfile]])).rows[0].unsafe;
  if(unsafe)refuse('PRODUCTION_BACKUP_CROSS_ENVIRONMENT_ACCESS_REFUSED');
}
async function assertOperatorSession(operator:pg.Client,database:string) {
  const identity=(await operator.query('SELECT current_database() database,current_user name,session_user session')).rows[0];
  if(identity.database!==database || identity.name!==productionBackupLogin || identity.session!==productionBackupLogin)refuse('PRODUCTION_BACKUP_IDENTITY_MISMATCH');
}
type Dependencies={existingPassword?:string;persistPassword(password:string):Promise<void>;connectOperator(password:string):Promise<pg.Client>};
// Tests inject only disposable loopback connections; the CLI uses verified direct Neon TLS.
export async function prepareProductionBackup(admin:pg.Client,input:ReleaseTarget,dependencies:Dependencies) {
  const target=productionTarget(input);
  if(dependencies.existingPassword!==undefined && !passwordPattern.test(dependencies.existingPassword))refuse('PRODUCTION_BACKUP_CREDENTIAL_INVALID');
  const schema=await supportedSchema(admin,target.database);
  if(![4,8,9,schema.manifest.length].includes(schema.history.length))refuse('PRODUCTION_BACKUP_SCHEMA_PREFIX_REQUIRED');
  if(!(await admin.query('SELECT pg_try_advisory_lock($1) AS acquired',[lock])).rows[0].acquired)refuse('PRODUCTION_BACKUP_BUSY');
  let operator:pg.Client|undefined;
  try {
    const existing=await roleState(admin,productionBackupLogin);
    if(existing && !dependencies.existingPassword)refuse('PRODUCTION_BACKUP_CREDENTIAL_OWNERSHIP_REQUIRED');
    await safeExistingRole(admin,productionBackupProfile,false,schema.tables);
    await safeExistingRole(admin,productionBackupLogin,true,schema.tables);
    await assertEnvironmentIsolation(admin);
    const password=dependencies.existingPassword ?? randomBytes(32).toString('base64url');
    if(existing) {
      operator=await dependencies.connectOperator(password);
      await assertOperatorSession(operator,target.database);
      await operator.end();operator=undefined;
    }
    // A failed save must leave no freshly created or password-rotated role.
    await dependencies.persistPassword(password);
    await admin.query('BEGIN');
    try {
      if(!(await roleState(admin,productionBackupProfile)))await admin.query((await admin.query("SELECT format('CREATE ROLE %I NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS NOREPLICATION',$1::text) sql",[productionBackupProfile])).rows[0].sql);
      if(!existing)await admin.query((await admin.query("SELECT format('CREATE ROLE %I LOGIN INHERIT PASSWORD %L NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS NOREPLICATION',$1::text,$2::text) sql",[productionBackupLogin,password])).rows[0].sql);
      await admin.query('GRANT sune_backup_reader TO sune_ops_production_reader');
      await admin.query('GRANT CONNECT ON DATABASE sune_production TO sune_ops_production_reader');
      await safeExistingRole(admin,productionBackupProfile,false,schema.tables);
      await safeExistingRole(admin,productionBackupLogin,true,schema.tables);
      await assertEnvironmentIsolation(admin);
      await admin.query('COMMIT');
    }catch(error){await admin.query('ROLLBACK');throw error;}
    await admin.query('BEGIN');
    try {
      // Reader grants only, with no migration, retention or Worker preparation.
      const checked=await supportedSchema(admin,target.database);
      if(![4,8,9,checked.manifest.length].includes(checked.history.length) || checked.history.length!==schema.history.length)refuse('PRODUCTION_BACKUP_SCHEMA_CHANGED');
      await safeExistingRole(admin,productionBackupProfile,false,checked.tables);
      await safeExistingRole(admin,productionBackupLogin,true,checked.tables);
      await assertEnvironmentIsolation(admin);
      await admin.query('GRANT USAGE ON SCHEMA public TO sune_backup_reader');
      await admin.query('GRANT SELECT ON '+checked.tables.map(t=>'public.'+t).join(',')+' TO sune_backup_reader');
      await admin.query('GRANT SELECT ON public.console_entries_sequence_seq TO sune_backup_reader');
      await admin.query('COMMIT');
    }catch(error){await admin.query('ROLLBACK');throw error;}
    operator=await dependencies.connectOperator(password);
    const verified=await assertProductionBackupIdentity(operator,target.database);
    return {event:'sune.production.backup-reader-prepared',environment:'production',database:target.database,login:productionBackupLogin,
      profile:productionBackupProfile,migrationCount:verified.history.length,tableCount:verified.tables.length,
      readOnly:true,migrationsApplied:false,retentionApply:false,deployed:false,secretDetailsOmitted:true};
  }finally{await operator?.end().catch(()=>{});await admin.query('SELECT pg_advisory_unlock($1)',[lock]).catch(()=>{});}
}
async function privateDirectory(root:string) {
  const base=await realpath(root);let parent=base;
  for(const name of ['.local','releases']) {
    const directory=join(parent,name);await mkdir(directory,{recursive:true,mode:0o700});
    const info=await lstat(directory);if(!info.isDirectory() || info.isSymbolicLink() || dirname(await realpath(directory))!==parent)refuse('PRODUCTION_BACKUP_PRIVATE_PATH_REQUIRED');
    parent=await realpath(directory);
    if(process.platform!=='win32')await chmod(parent,0o700);
  }
  return parent;
}
async function existingPrivateFile(path:string) {
  try {
    const info=await lstat(path);
    if(!info.isFile() || info.isSymbolicLink() || info.nlink!==1 || info.size>32768 || dirname(await realpath(path))!==await realpath(dirname(path)))refuse('PRODUCTION_BACKUP_PRIVATE_PATH_REQUIRED');
    if(process.platform!=='win32' && (info.mode & 0o077))refuse('PRODUCTION_BACKUP_PRIVATE_PATH_REQUIRED');
    return await readFile(path,'utf8');
  }catch(error){if((error as NodeJS.ErrnoException).code==='ENOENT')return undefined;throw error;}
}
async function atomicPrivateFile(path:string,content:string) {
  await existingPrivateFile(path);
  const temporary=path+'.'+randomUUID()+'.tmp',handle=await open(temporary,'wx',0o600);
  try {
    // Restrict the EMPTY new file before writing any secret bytes.
    if(process.platform==='win32') {
      const identity=(await runFile('whoami.exe',[],{windowsHide:true})).stdout.trim();if(!identity)refuse('PRODUCTION_BACKUP_PRIVATE_PATH_REQUIRED');
      await runFile('icacls.exe',[temporary,'/inheritance:r','/grant:r',identity+':F','*S-1-5-18:F','*S-1-5-32-544:F'],{windowsHide:true});
    }
    await handle.writeFile(content);await handle.sync();await handle.close();await rename(temporary,path);
  }catch(error){await handle.close().catch(()=>{});await unlink(temporary).catch(()=>{});throw error;}
}
function operatorUrl(raw:string) {
  let url:URL;try{url=new URL(parseNeonInput(raw).connectionString);}catch{return refuse('PRODUCTION_BACKUP_DATABASE_URL_INVALID');}
  if(decodeURIComponent(url.pathname.slice(1))!=='sune_production' || decodeURIComponent(url.username)!==productionBackupLogin ||
    !passwordPattern.test(decodeURIComponent(url.password)))refuse('PRODUCTION_BACKUP_DATABASE_URL_INVALID');
  url.search='?sslmode=verify-full';return url;
}
function ownedValues(raw:string) {
  const values=parseEnv(raw),names=Object.keys(values);
  if(names.length!==2 || names.some(name=>!['OPERATOR_PASSWORD','SUNE_OPS_DATABASE_URL'].includes(name)) ||
    !values.OPERATOR_PASSWORD || !passwordPattern.test(values.OPERATOR_PASSWORD) || !values.SUNE_OPS_DATABASE_URL)refuse('PRODUCTION_BACKUP_CREDENTIAL_FILE_INVALID');
  const url=operatorUrl(values.SUNE_OPS_DATABASE_URL!);
  if(decodeURIComponent(url.password)!==values.OPERATOR_PASSWORD)refuse('PRODUCTION_BACKUP_CREDENTIAL_FILE_INVALID');
  return values;
}
export async function saveProductionBackupEnvironment(root:string,rawUrl:string) {
  const url=operatorUrl(rawUrl),directory=await privateDirectory(root),path=join(directory,'production-backup-reader.env');
  const prior=await existingPrivateFile(path);
  if(prior!==undefined && ownedValues(prior).SUNE_OPS_DATABASE_URL!==url.href)refuse('PRODUCTION_BACKUP_CREDENTIAL_CHANGED');
  const values={OPERATOR_PASSWORD:decodeURIComponent(url.password),SUNE_OPS_DATABASE_URL:url.href};
  await atomicPrivateFile(path,Object.entries(values).map(([name,value])=>name+'='+JSON.stringify(value)).join('\n')+'\n');return values;
}
export async function main(args:string[]) {
  const target=parseProductionBackupArgs(args),root=fileURLToPath(new URL('../../',import.meta.url));
  const setup=parseEnv(await readFile(join(root,'.env.setup'),'utf8')),input=parseNeonInput(setup.NEON_DATABASE_URL),adminUrl=new URL(input.connectionString);
  adminUrl.pathname='/'+target.database;
  const directory=await privateDirectory(root),raw=await existingPrivateFile(join(directory,'production-backup-reader.env')),existing=raw===undefined?undefined:ownedValues(raw);
  if(existing && new URL(existing.SUNE_OPS_DATABASE_URL!).hostname!==adminUrl.hostname)refuse('PRODUCTION_BACKUP_CREDENTIAL_TARGET_MISMATCH');
  const connection=await connectNeon({...input,connectionString:adminUrl.href});
  try {
    const proof=await prepareProductionBackup(connection.client,target,{
      ...(existing?{existingPassword:existing.OPERATOR_PASSWORD!}:{}),
      persistPassword:async password=>{const url=new URL(adminUrl);url.username=productionBackupLogin;url.password=password;await saveProductionBackupEnvironment(root,url.href);},
      connectOperator:async password=>{const url=new URL(adminUrl);url.username=productionBackupLogin;url.password=password;return (await connectNeon(parseNeonInput(url.href))).client;}
    });
    console.log(JSON.stringify({...proof,credentialFile:'.local/releases/production-backup-reader.env'}));
  }finally{await connection.client.end();}
}
if(process.argv[1] && pathToFileURL(resolve(process.argv[1])).href===import.meta.url) {
  main(process.argv.slice(2)).catch(error=>{
    const code=error instanceof ProductionBackupPreparationError || error instanceof OperationsError || error instanceof SetupError || error instanceof ReleaseTargetError?error.code:'PRODUCTION_BACKUP_PREPARE_FAILED';
    console.error(JSON.stringify({error:code,secretDetailsOmitted:true}));process.exitCode=1;
  });
}
