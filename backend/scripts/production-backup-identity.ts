import type pg from 'pg';
import { OperationsError,supportedSchema } from './ops-schema.js';
import { assertOperationsRole } from './operations-privileges.js';

export const productionBackupLogin='sune_ops_production_reader';
export const productionBackupProfile='sune_backup_reader';

// This guard only observes privileges. Provisioning must grant the complete
// reader profile before calling it; capture must call it before reading rows.
export async function assertProductionBackupIdentity(client:pg.Client,expectedDatabase='sune_production') {
  if(expectedDatabase!=='sune_production')throw new OperationsError('DATABASE_TARGET_MISMATCH');
  const identity=(await client.query('SELECT current_database() AS database,current_user AS login,session_user AS session')).rows[0];
  if(identity.database!==expectedDatabase)throw new OperationsError('DATABASE_TARGET_MISMATCH');
  if(identity.login!==productionBackupLogin || identity.session!==productionBackupLogin)throw new OperationsError('SAFE_OPERATIONS_ROLE_REQUIRED');
  const schema=await supportedSchema(client,expectedDatabase);
  if(![4,8,9,schema.manifest.length].includes(schema.history.length))throw new OperationsError('SUPPORTED_PRODUCTION_SCHEMA_REQUIRED');
  const roles=[productionBackupLogin,productionBackupProfile];
  const found=(await client.query('SELECT rolname,rolcanlogin,rolinherit,rolsuper,rolcreatedb,rolcreaterole,rolbypassrls,rolreplication FROM pg_roles WHERE rolname=ANY($1::text[])',[roles])).rows;
  if(found.length!==2 || found.some(role=>role.rolsuper || role.rolcreatedb || role.rolcreaterole || role.rolbypassrls || role.rolreplication || !role.rolinherit || role.rolcanlogin!==(role.rolname===productionBackupLogin)))throw new OperationsError('SAFE_OPERATIONS_ROLE_REQUIRED');
  const memberships=(await client.query('SELECT member.rolname AS member,parent.rolname AS parent,m.admin_option FROM pg_auth_members m JOIN pg_roles member ON member.oid=m.member JOIN pg_roles parent ON parent.oid=m.roleid WHERE member.rolname=ANY($1::text[])',[roles])).rows;
  if(memberships.length!==1 || memberships[0].member!==productionBackupLogin || memberships[0].parent!==productionBackupProfile || memberships[0].admin_option)throw new OperationsError('SAFE_OPERATIONS_ROLE_REQUIRED');
  const owns=(await client.query("SELECT EXISTS(SELECT 1 FROM pg_shdepend d JOIN pg_roles r ON r.oid=d.refobjid WHERE d.refclassid='pg_authid'::regclass AND d.deptype='o' AND r.rolname=ANY($1::text[])) AS unsafe",[roles])).rows[0].unsafe;
  if(owns)throw new OperationsError('SAFE_OPERATIONS_ROLE_REQUIRED');
  await assertOperationsRole(client,productionBackupProfile,schema.tables);
  const reads=(await client.query("SELECT bool_and(has_schema_privilege(r,'public','USAGE')) AND bool_and(has_table_privilege(r,'public.'||t,'SELECT')) AS allowed FROM unnest($1::text[]) r CROSS JOIN unnest($2::text[]) t",[roles,schema.tables])).rows[0].allowed;
  const sequences=(await client.query("SELECT bool_and(has_sequence_privilege(r,'public.console_entries_sequence_seq','SELECT')) AND NOT bool_or(has_sequence_privilege(r,'public.console_entries_sequence_seq','USAGE,UPDATE')) AS allowed FROM unnest($1::text[]) r",[roles])).rows[0].allowed;
  const isolation=(await client.query("SELECT has_database_privilege($1,current_database(),'CONNECT') AND NOT has_database_privilege($2,current_database(),'CONNECT') AND NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='sune_ops_staging_reader' AND has_database_privilege(oid,current_database(),'CONNECT')) AND NOT EXISTS(SELECT 1 FROM pg_database WHERE datname='sune_staging' AND has_database_privilege($1,oid,'CONNECT')) AS allowed",roles)).rows[0].allowed;
  if(!reads || !sequences || !isolation)throw new OperationsError('SAFE_OPERATIONS_ROLE_REQUIRED');
  return schema;
}
