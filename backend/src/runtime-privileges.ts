import type pg from 'pg';
// Run only with a migration/admin connection, never during API startup.
export async function grantRuntimePrivileges(connection:pg.Client,role:string='sune_runtime') {
  if(!['sune_runtime','sune_runtime_staging'].includes(role))throw new Error('SAFE_RUNTIME_ROLE_REQUIRED');
  // Keep every existing grant unchanged; substitute only the fixed recipient.
  // The allowlist makes this SQL identifier independent of user-supplied text.
  const recipient=role==='sune_runtime_staging'?'"sune_runtime_staging"':'"sune_runtime"';
  const client={query:(statement:string)=>connection.query(statement.replace(/ TO sune_runtime$/,' TO '+recipient))};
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
  await client.query('GRANT UPDATE(state,revision,agent_name,allowed_tiers) ON agent_grants TO sune_runtime');
  await client.query('GRANT UPDATE(used_at) ON auth_exchange_guards TO sune_runtime');
  await client.query('GRANT SELECT,INSERT ON connector_enrollments,connectors,connector_reports,observations TO sune_runtime');
  await client.query('GRANT UPDATE(encrypted_code,revoked_at,consumed_at) ON connector_enrollments TO sune_runtime');
  await client.query('GRANT UPDATE(sequence,credential_hash,credential_generation,credential_rotated_at,expires_at) ON connectors TO sune_runtime');
  await client.query('GRANT SELECT,INSERT ON connector_rotation_receipts,connector_credential_events TO sune_runtime');
  await client.query('GRANT UPDATE(rotation_id,previous_hash,next_hash,generation,valid_until) ON connector_rotation_receipts TO sune_runtime');
  await client.query('GRANT UPDATE(body,received_at,last_observed_at) ON connector_reports TO sune_runtime');
  await client.query('GRANT UPDATE(payload,players,observed_at,received_at,source_kind,connection_state,binding_version) ON observations TO sune_runtime');
  await client.query('GRANT UPDATE(rules,revision) ON policies TO sune_runtime');
  await client.query('GRANT SELECT,INSERT ON operations,operation_outbox,operation_events TO sune_runtime');
  await client.query('GRANT UPDATE(state,revision,approver_id,approval_hash,approved_at,result_code,finished_at) ON operations TO sune_runtime');
  await client.query('GRANT UPDATE(state,execution_id,started_at,deadline,finished_at,result_code) ON operation_outbox TO sune_runtime');
  // Admission state is shared; runtime cannot delete counters or change scope IDs.
  await client.query('GRANT SELECT,INSERT ON capacity_counters TO sune_runtime');
  await client.query('GRANT UPDATE(window_start,used) ON capacity_counters TO sune_runtime');
  await client.query('GRANT SELECT,INSERT,DELETE ON capacity_leases TO sune_runtime');
}
