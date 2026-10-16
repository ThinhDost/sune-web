import type pg from 'pg';
import { OperationsError,supportedSchema } from './ops-schema.js';

const retentionTables=['sessions','oidc_flows','idempotency_records','auth_exchange_guards','connector_enrollments','connector_rotation_receipts','console_entries','agent_grants','capacity_leases'];
async function rejectOperatorOwnership(client:pg.Client,role:string) {
  const owner=(await client.query("SELECT EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND pg_has_role((SELECT oid FROM pg_roles WHERE rolname=$1),c.relowner,'USAGE')) OR EXISTS(SELECT 1 FROM pg_namespace n WHERE n.nspname='public' AND pg_has_role((SELECT oid FROM pg_roles WHERE rolname=$1),n.nspowner,'USAGE')) OR EXISTS(SELECT 1 FROM pg_database d WHERE d.datname=current_database() AND pg_has_role((SELECT oid FROM pg_roles WHERE rolname=$1),d.datdba,'USAGE')) AS unsafe",[role])).rows[0].unsafe;
  if(owner)throw new OperationsError('SAFE_OPERATIONS_ROLE_REQUIRED');
}
const maintenanceUpdates:Record<string,string[]>={operations:['state','revision','result_code','finished_at'],operation_outbox:['state','result_code','finished_at'],workspaces:['id']};
async function safeWriteProfile(client:pg.Client,role:string,tables:string[],profile=role) {
  // Check all relations in one round trip; scheduler budgets include Neon latency.
  const rules=tables.map(table=>({table_name:table,allow_insert:profile==='sune_maintenance' && table==='operation_events',
    allow_delete:profile==='sune_maintenance' && retentionTables.includes(table),
    update_columns:profile==='sune_maintenance'?maintenanceUpdates[table] ?? []:[]}));
  const unsafe=(await client.query("SELECT EXISTS(SELECT 1 FROM jsonb_to_recordset($2::jsonb) AS r(table_name text,allow_insert boolean,allow_delete boolean,update_columns text[]) JOIN pg_class c ON c.relname=r.table_name JOIN pg_namespace n ON n.oid=c.relnamespace AND n.nspname='public' WHERE has_table_privilege($1,c.oid,'TRUNCATE,REFERENCES,TRIGGER') OR has_any_column_privilege($1,c.oid,'REFERENCES') OR (NOT r.allow_insert AND has_any_column_privilege($1,c.oid,'INSERT')) OR (NOT r.allow_delete AND has_table_privilege($1,c.oid,'DELETE')) OR EXISTS(SELECT 1 FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped AND NOT(a.attname=ANY(r.update_columns)) AND has_column_privilege($1,c.oid,a.attnum,'UPDATE'))) AS unsafe",[role,JSON.stringify(rules)])).rows[0].unsafe;
  if(unsafe)throw new OperationsError('SAFE_OPERATIONS_ROLE_REQUIRED');
}

// Called deliberately by a DB administrator, never from an API request or CLI startup.
export async function grantOperationsPrivileges(client:pg.Client,expectedDatabase:string) {
  await client.query('BEGIN');
  try {
    const schema=await supportedSchema(client,expectedDatabase);
    for(const role of ['sune_backup_reader','sune_maintenance']) {
      const found=(await client.query('SELECT rolsuper,rolcreatedb,rolcreaterole,rolbypassrls,rolreplication FROM pg_roles WHERE rolname=$1',[role])).rows[0];
      if(!found || found.rolsuper || found.rolcreatedb || found.rolcreaterole || found.rolbypassrls || found.rolreplication)throw new OperationsError('SAFE_OPERATIONS_ROLE_REQUIRED');
      const inherited=(await client.query('SELECT 1 FROM pg_auth_members WHERE member=(SELECT oid FROM pg_roles WHERE rolname=$1)',[role])).rowCount;
      const broad=(await client.query(`SELECT has_schema_privilege($1,'public','CREATE') AS create_schema,
        has_database_privilege($1,current_database(),'CREATE') AS create_database,
        has_table_privilege($1,'public.audit_events','INSERT,UPDATE,DELETE') AS audit_write`,[role])).rows[0];
      if(inherited || broad.create_schema || broad.create_database || broad.audit_write)throw new OperationsError('SAFE_OPERATIONS_ROLE_REQUIRED');
      await rejectOperatorOwnership(client,role);
      await safeWriteProfile(client,role,schema.tables);
      await client.query(`GRANT USAGE ON SCHEMA public TO ${role}`);
      await client.query(`GRANT SELECT ON ${schema.tables.map(t=>'public.'+t).join(',')} TO ${role}`);
    }
    await client.query('GRANT SELECT ON public.console_entries_sequence_seq TO sune_backup_reader');
    const deletable=retentionTables.filter(t=>schema.tables.includes(t));
    await client.query(`GRANT DELETE ON ${deletable.map(t=>'public.'+t).join(',')} TO sune_maintenance`);
    if(schema.tables.includes('operations')) {
      await client.query('GRANT UPDATE(state,revision,result_code,finished_at) ON operations TO sune_maintenance');
      await client.query('GRANT UPDATE(state,result_code,finished_at) ON operation_outbox TO sune_maintenance');
      await client.query('GRANT UPDATE(id) ON workspaces TO sune_maintenance');
      await client.query('GRANT INSERT ON operation_events TO sune_maintenance');
    }
    await client.query('COMMIT');
  }catch(error){await client.query('ROLLBACK');throw error;}
}

// Validate the effective scheduler login, including inherited/public privileges.
export async function assertOperationsRole(client:pg.Client,expectedRole:string,tables:string[]) {
  if(!['sune_backup_reader','sune_maintenance'].includes(expectedRole))throw new OperationsError('SAFE_OPERATIONS_ROLE_REQUIRED');
  const name=(await client.query('SELECT current_user AS name')).rows[0].name as string;
  for(const role of [...new Set([name,expectedRole])]) {
    const found=(await client.query('SELECT rolsuper,rolcreatedb,rolcreaterole,rolbypassrls,rolreplication FROM pg_roles WHERE rolname=$1',[role])).rows[0];
    if(!found || found.rolsuper || found.rolcreatedb || found.rolcreaterole || found.rolbypassrls || found.rolreplication)throw new OperationsError('SAFE_OPERATIONS_ROLE_REQUIRED');
    const parent=(await client.query('SELECT 1 FROM pg_auth_members WHERE member=(SELECT oid FROM pg_roles WHERE rolname=$1) AND roleid<>(SELECT oid FROM pg_roles WHERE rolname=$2)',[role,role===name?expectedRole:role])).rowCount;
    const broad=(await client.query("SELECT has_schema_privilege($1,'public','CREATE') OR has_database_privilege($1,current_database(),'CREATE') AS unsafe",[role])).rows[0].unsafe;
    if(parent || broad)throw new OperationsError('SAFE_OPERATIONS_ROLE_REQUIRED');
    await rejectOperatorOwnership(client,role);
  }
  if(name!==expectedRole && !(await client.query("SELECT pg_has_role(current_user,$1,'USAGE') AS allowed",[expectedRole])).rows[0].allowed)throw new OperationsError('SAFE_OPERATIONS_ROLE_REQUIRED');
  await safeWriteProfile(client,expectedRole,tables,expectedRole);
  await safeWriteProfile(client,name,tables,expectedRole);
}
