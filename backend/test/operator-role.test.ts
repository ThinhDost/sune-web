import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:net';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pg from 'pg';
import { LocalPostgres } from '../scripts/local-postgres.js';
import { migrate, migrationManifest } from '../src/migrate.js';
import { grantOperationsPrivileges, assertOperationsRole } from '../scripts/operations-privileges.js';

const database = 'sune_operator_role_test', administrator = 'sune_role_admin', password = randomBytes(24).toString('hex');
let cluster: LocalPostgres, admin: pg.Client, tables: string[], port: number;
async function connect(user: string) {
  const client = new pg.Client({ host: '127.0.0.1', port, user, password, database });
  client.on('error', () => {}); await client.connect(); return client;
}
before(async () => {
  const listener = createServer(); await new Promise<void>(done => listener.listen(0, '127.0.0.1', done));
  port = (listener.address() as { port: number }).port; await new Promise<void>(done => listener.close(() => done()));
  cluster = new LocalPostgres({ databaseDir: await mkdtemp(join(tmpdir(), 'sune-operator-role-')), port, user: administrator, password,
    persistent: true, createPostgresUser: false, authMethod: 'scram-sha-256', postgresFlags: ['-h', '127.0.0.1'],
    initdbFlags: ['--encoding=UTF8', '--locale=C'], onLog: () => {}, onError: () => {} });
  await cluster.initialise(); await cluster.start(); await cluster.createDatabase(database);
  const pool = new pg.Pool({ host: '127.0.0.1', port, user: administrator, password, database });
  try { await migrate(pool); } finally { await pool.end(); }
  tables = ['schema_migrations', ...(await migrationManifest()).flatMap(m => m.tables)];
  admin = await connect(administrator); await admin.query('REVOKE CREATE ON SCHEMA public FROM PUBLIC');
  for (const role of ['sune_backup_reader', 'sune_maintenance', 'sune_reader_login', 'sune_extra_parent']) {
    const login = role === 'sune_extra_parent' ? 'NOLOGIN' : 'LOGIN';
    await admin.query(`CREATE ROLE ${role} ${login} PASSWORD '${password}' NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS NOREPLICATION`);
  }
  await admin.query('GRANT sune_backup_reader TO sune_reader_login'); await grantOperationsPrivileges(admin, database);
}, { timeout: 120000 });
after(async () => { await admin?.end(); await cluster?.stop(); });
const refused = /SAFE_OPERATIONS_ROLE_REQUIRED/;

test('Restricted direct logins and a single allowed inherited operator group pass the effective privilege profile', async () => {
  for (const [login, expected] of [['sune_backup_reader', 'sune_backup_reader'], ['sune_maintenance', 'sune_maintenance'], ['sune_reader_login', 'sune_backup_reader']]) {
    const client = await connect(login!);
    try { await assertOperationsRole(client, expected!, tables); } finally { await client.end(); }
  }
  await grantOperationsPrivileges(admin, database);
});
test('A table owner remains dangerous after REVOKE own DML and both runtime/provisioning checks refuse it', async () => {
  await admin.query('ALTER TABLE users OWNER TO sune_backup_reader');
  await admin.query('REVOKE ALL ON users FROM sune_backup_reader'); await admin.query('GRANT SELECT ON users TO sune_backup_reader');
  const client = await connect('sune_backup_reader');
  try {
    const acl = (await client.query("SELECT has_table_privilege(current_user,'users','INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') AS unsafe")).rows[0];
    assert.equal(acl.unsafe, false, 'Revoked owner can look safe to an ACL-only check');
    await assert.rejects(assertOperationsRole(client, 'sune_backup_reader', tables), refused);
    await assert.rejects(grantOperationsPrivileges(admin, database), refused);
    await client.query('ALTER TABLE users ADD COLUMN owner_capability_probe text');
  } finally {
    await client.end(); await admin.query('ALTER TABLE users DROP COLUMN IF EXISTS owner_capability_probe');
    await admin.query('ALTER TABLE users OWNER TO sune_role_admin'); await grantOperationsPrivileges(admin, database);
  }
});
test('An inherited allowed operator group owning an application relation is refused despite revoked write ACLs', async () => {
  await admin.query('ALTER TABLE users OWNER TO sune_backup_reader');
  await admin.query('REVOKE ALL ON users FROM sune_backup_reader'); await admin.query('GRANT SELECT ON users TO sune_backup_reader');
  const client = await connect('sune_reader_login');
  try {
    assert.equal((await client.query("SELECT has_any_column_privilege(current_user,'users','UPDATE') AS unsafe")).rows[0].unsafe, false);
    await assert.rejects(assertOperationsRole(client, 'sune_backup_reader', tables), refused);
  } finally {
    await client.end(); await admin.query('ALTER TABLE users OWNER TO sune_role_admin'); await grantOperationsPrivileges(admin, database);
  }
});
test('A schema owner with CREATE revoked is refused independently of schema CREATE ACLs', async () => {
  await admin.query('ALTER SCHEMA public OWNER TO sune_backup_reader'); await admin.query('REVOKE CREATE ON SCHEMA public FROM sune_backup_reader');
  const client = await connect('sune_backup_reader');
  try {
    assert.equal((await client.query("SELECT has_schema_privilege(current_user,'public','CREATE') AS unsafe")).rows[0].unsafe, false);
    await assert.rejects(assertOperationsRole(client, 'sune_backup_reader', tables), refused);
    await assert.rejects(grantOperationsPrivileges(admin, database), refused);
  } finally {
    await client.end(); await admin.query('ALTER SCHEMA public OWNER TO pg_database_owner'); await grantOperationsPrivileges(admin, database);
  }
});
test('A database owner cannot pass by revoking CREATE from itself and the implicit pg_database_owner schema role', async () => {
  await admin.query('ALTER DATABASE sune_operator_role_test OWNER TO sune_backup_reader');
  await admin.query('REVOKE CREATE ON DATABASE sune_operator_role_test FROM sune_backup_reader');
  await admin.query('REVOKE CREATE ON SCHEMA public FROM pg_database_owner');
  const client = await connect('sune_backup_reader');
  try {
    const acl = (await client.query("SELECT has_database_privilege(current_user,current_database(),'CREATE') OR has_schema_privilege(current_user,'public','CREATE') AS unsafe")).rows[0];
    assert.equal(acl.unsafe, false);
    await assert.rejects(assertOperationsRole(client, 'sune_backup_reader', tables), refused);
    await assert.rejects(grantOperationsPrivileges(admin, database), refused);
  } finally {
    await client.end(); await admin.query('ALTER DATABASE sune_operator_role_test OWNER TO sune_role_admin');
    await admin.query('GRANT CREATE ON SCHEMA public TO pg_database_owner'); await grantOperationsPrivileges(admin, database);
  }
});
test('Unexpected parent membership and unsafe privileges inherited from the expected group are refused', async () => {
  const client = await connect('sune_reader_login');
  try {
    await admin.query('GRANT sune_extra_parent TO sune_reader_login');
    await assert.rejects(assertOperationsRole(client, 'sune_backup_reader', tables), refused);
    await admin.query('REVOKE sune_extra_parent FROM sune_reader_login');
    await admin.query('GRANT UPDATE(display_name) ON users TO sune_backup_reader');
    await assert.rejects(assertOperationsRole(client, 'sune_backup_reader', tables), refused);
    await assert.rejects(grantOperationsPrivileges(admin, database), refused);
  } finally {
    await admin.query('REVOKE sune_extra_parent FROM sune_reader_login');
    await admin.query('REVOKE UPDATE(display_name) ON users FROM sune_backup_reader'); await client.end();
  }
});
