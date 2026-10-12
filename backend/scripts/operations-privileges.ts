import type pg from 'pg';
import { OperationsError,supportedSchema } from './ops-schema.js';

const retentionTables=['sessions','oidc_flows','idempotency_records','auth_exchange_guards','connector_enrollments','connector_rotation_receipts','console_entries','agent_grants'];
const maintenanceUpdates:Record<string,string[]>={operations:['state','revision','result_code','finished_at'],operation_outbox:['state','result_code','finished_at'],workspaces:['id']};
async function safeWriteProfile(client:pg.Client,role:string,tables:string[]) {
  for(const table of tables) {
    const insert=role==='sune_maintenance' && table==='operation_events',remove=role==='sune_maintenance' && retentionTables.includes(table);
    const denied=['TRUNCATE','REFERENCES','TRIGGER',...(!insert?['INSERT']:[]),...(!remove?['DELETE']:[])];
    const unsafe=(await client.query(`SELECT has_table_privilege($1,$2,$3) OR has_any_column_privilege($1,$2,'REFERENCES')
      OR (NOT $4 AND has_any_column_privilege($1,$2,'INSERT')) AS unsafe`,[role,'public.'+table,denied.join(','),insert])).rows[0].unsafe;
    const updates=role==='sune_maintenance'?maintenanceUpdates[table] ?? []:[];
    const badColumns=(await client.query(`SELECT 1 FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='public' AND c.relname=$2 AND a.attnum>0 AND NOT a.attisdropped AND NOT(a.attname=ANY($3::text[]))
      AND has_column_privilege($1,c.oid,a.attnum,'UPDATE') LIMIT 1`,[role,table,updates])).rowCount;
    if(unsafe || badColumns)throw new OperationsError('SAFE_OPERATIONS_ROLE_REQUIRED');
  }
}

// Called deliberately by a DB administrator, never from an API request or CLI startup.
export async function grantOperationsPrivileges(client:pg.Client,expectedDatabase:string) {
  await client.query('BEGIN');
  try {
    const schema=await supportedSchema(client,expectedDatabase);
    for(const role of ['sune_backup_reader','sune_maintenance']) {
      const found=(await client.query('SELECT rolsuper,rolcreatedb,rolcreaterole,rolbypassrls FROM pg_roles WHERE rolname=$1',[role])).rows[0];
      if(!found || found.rolsuper || found.rolcreatedb || found.rolcreaterole || found.rolbypassrls)throw new OperationsError('SAFE_OPERATIONS_ROLE_REQUIRED');
      const inherited=(await client.query('SELECT 1 FROM pg_auth_members WHERE member=(SELECT oid FROM pg_roles WHERE rolname=$1)',[role])).rowCount;
      const broad=(await client.query(`SELECT has_schema_privilege($1,'public','CREATE') AS create_schema,
        has_database_privilege($1,current_database(),'CREATE') AS create_database,
        has_table_privilege($1,'public.audit_events','INSERT,UPDATE,DELETE') AS audit_write`,[role])).rows[0];
      if(inherited || broad.create_schema || broad.create_database || broad.audit_write)throw new OperationsError('SAFE_OPERATIONS_ROLE_REQUIRED');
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
