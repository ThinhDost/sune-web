import type pg from 'pg';
// Run only with a migration/admin connection, never during API startup.
export async function grantRuntimePrivileges(client:pg.Client) {
  await client.query('GRANT USAGE ON SCHEMA public TO sune_runtime');
  await client.query('GRANT SELECT ON schema_migrations,users,identities,sessions,oidc_flows,workspaces,memberships,connections,connection_checks,host_credential_refs,servers,policies,observations,console_entries,mcp_instances,workspace_entitlements,idempotency_records TO sune_runtime');
  await client.query('GRANT INSERT ON users,identities,sessions,oidc_flows,workspaces,memberships,workspace_entitlements,idempotency_records,audit_events,connections,connection_checks,servers,policies,mcp_instances TO sune_runtime');
  await client.query('GRANT UPDATE(revoked_at) ON sessions TO sune_runtime');
  // PostgreSQL row locks require UPDATE privilege on at least one column.
  await client.query('GRANT UPDATE(id) ON users TO sune_runtime');
  await client.query('GRANT UPDATE(workspace_id) ON memberships TO sune_runtime');
  await client.query('GRANT UPDATE(name,revision) ON workspaces TO sune_runtime');
  await client.query('GRANT UPDATE(endpoint,credential_ref,binding_version,revision,state,capabilities,provenance,updated_at) ON connections TO sune_runtime');
  await client.query('GRANT UPDATE(state,revision,external_server_id,capabilities,provenance,error_code,finished_at,valid_until) ON connection_checks TO sune_runtime');
  await client.query('GRANT UPDATE(name,normalized_name,revision) ON servers TO sune_runtime');
  await client.query('GRANT UPDATE(state,revision,updated_at) ON mcp_instances TO sune_runtime');
  await client.query('GRANT UPDATE(id) ON host_credential_refs TO sune_runtime');
  await client.query('GRANT UPDATE(workspace_id) ON workspace_entitlements TO sune_runtime');
  await client.query('GRANT DELETE ON oidc_flows,idempotency_records TO sune_runtime');
  await client.query('GRANT SELECT,INSERT ON agent_grants,auth_exchange_guards TO sune_runtime');
  await client.query('GRANT UPDATE(state,revision) ON agent_grants TO sune_runtime');
  await client.query('GRANT UPDATE(used_at) ON auth_exchange_guards TO sune_runtime');
}
