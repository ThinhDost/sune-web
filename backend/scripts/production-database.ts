import { readFile, writeFile } from 'node:fs/promises';
import { parseEnv } from 'node:util';
import { randomBytes } from 'node:crypto';
import { connectNeon, parseNeonInput, migrateNeon, SetupError } from './neon-setup.js';

const database = 'sune_production', role = 'sune_runtime';
async function main() {
  const setup = parseEnv(await readFile(new URL('../../.env.setup', import.meta.url), 'utf8'));
  const input = parseNeonInput(setup.NEON_DATABASE_URL);
  const admin = await connectNeon(input);
  let password: string;
  let existing: Record<string, string | undefined> = {};
  try { existing = parseEnv(await readFile(new URL('../../.env.production', import.meta.url), 'utf8')); } catch { /* first provision */ }
  password = existing.RUNTIME_PASSWORD ?? randomBytes(32).toString('base64url');
  try {
    const target = await admin.client.query('SELECT 1 FROM pg_database WHERE datname=$1', [database]);
    if (!target.rowCount) await admin.client.query('CREATE DATABASE sune_production');
    const found = await admin.client.query('SELECT rolcanlogin,rolsuper,rolcreatedb,rolcreaterole,rolbypassrls FROM pg_roles WHERE rolname=$1', [role]);
    if (found.rowCount && !existing.RUNTIME_PASSWORD) throw new SetupError('RUNTIME_ROLE_ALREADY_EXISTS_WITHOUT_LOCAL_CREDENTIAL');
    if (!found.rowCount) {
      await writeFile(new URL('../../.env.production', import.meta.url), `RUNTIME_PASSWORD=${JSON.stringify(password)}\n`, { mode: 0o600, flag: 'wx' }).catch(async error => {
        if (existing.RUNTIME_PASSWORD) return;
        throw error;
      });
      await admin.client.query(`CREATE ROLE sune_runtime LOGIN PASSWORD '${password}' NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS`);
    }
    // Do not rotate an existing role or touch development database privileges.
    if (found.rows.some(r => !r.rolcanlogin || r.rolsuper || r.rolcreatedb || r.rolcreaterole || r.rolbypassrls)) throw new SetupError('UNSAFE_RUNTIME_ROLE');
  } finally { await admin.client.end(); }
  const adminUrl = new URL(input.connectionString); adminUrl.pathname = '/' + database;
  const production = await connectNeon({ ...input, connectionString: adminUrl.href });
  try {
    await migrateNeon(production.client, database);
    await production.client.query('BEGIN');
    try {
      await production.client.query('REVOKE ALL ON DATABASE sune_production FROM PUBLIC');
      await production.client.query('GRANT CONNECT ON DATABASE sune_production TO sune_runtime');
      await production.client.query('REVOKE ALL ON SCHEMA public FROM PUBLIC');
      await production.client.query('GRANT USAGE ON SCHEMA public TO sune_runtime');
      await production.client.query('GRANT SELECT ON schema_migrations,users,identities,sessions,oidc_flows,workspaces,memberships,connections,servers,policies,observations,console_entries,mcp_instances,workspace_entitlements,idempotency_records TO sune_runtime');
      await production.client.query('GRANT INSERT ON users,identities,sessions,oidc_flows,workspaces,memberships,workspace_entitlements,idempotency_records,audit_events TO sune_runtime');
      await production.client.query('GRANT UPDATE(revoked_at) ON sessions TO sune_runtime');
      // PostgreSQL row locks require UPDATE privilege on at least one column.
      await production.client.query('GRANT UPDATE(id) ON users TO sune_runtime');
      await production.client.query('GRANT UPDATE(workspace_id) ON memberships TO sune_runtime');
      await production.client.query('GRANT UPDATE(name,revision) ON workspaces TO sune_runtime');
      await production.client.query('GRANT DELETE ON oidc_flows,idempotency_records TO sune_runtime');
      await production.client.query('COMMIT');
    } catch (error) { await production.client.query('ROLLBACK'); throw error; }
  } finally { await production.client.end(); }
  const runtimeUrl = new URL(adminUrl); runtimeUrl.username = role; runtimeUrl.password = password;
  const runtime = await connectNeon({ ...input, connectionString: runtimeUrl.href });
  try {
    const permissions = (await runtime.client.query(`SELECT current_database() AS database, current_user AS role,
      has_schema_privilege(current_user,'public','CREATE') AS can_create,
      has_table_privilege(current_user,'sessions','INSERT') AS can_sign_in,
      has_table_privilege(current_user,'audit_events','UPDATE,DELETE') AS can_modify_audit,
      has_table_privilege(current_user,'schema_migrations','INSERT,UPDATE,DELETE') AS can_migrate`)).rows[0];
    if (permissions.can_create || permissions.can_modify_audit || permissions.can_migrate || !permissions.can_sign_in) throw new SetupError('RUNTIME_PRIVILEGE_CHECK_FAILED');
    console.log(JSON.stringify({ action: 'production-database-ready', ...runtime.security, ...permissions, fixturesSeeded: false }));
  } finally { await runtime.client.end(); }
  const discord = parseEnv(await readFile(new URL('../../.env.discord', import.meta.url), 'utf8'));
  const values = { ...existing, RUNTIME_PASSWORD: password, NEON_RUNTIME_URL: runtimeUrl.href,
    DISCORD_CLIENT_SECRET: discord.DISCORD_CLIENT_SECRET!,
    CURSOR_SIGNING_KEY: existing.CURSOR_SIGNING_KEY ?? randomBytes(32).toString('base64'),
    OIDC_FLOW_KEY: existing.OIDC_FLOW_KEY ?? randomBytes(32).toString('base64') };
  // Private, git-ignored input for Hyperdrive/secrets. Never copied to Pages.
  await writeFile(new URL('../../.env.production', import.meta.url), Object.entries(values).map(([k,v])=>`${k}=${JSON.stringify(v)}`).join('\n')+'\n', { mode: 0o600 });
}
main().catch(error => { console.error(JSON.stringify({ error: error instanceof SetupError ? error.code : 'PRODUCTION_DATABASE_FAILED', secretDetailsOmitted: true })); process.exitCode=1; });
