-- Technical admission limits shared by all API/Worker isolates; unrelated to billing.
CREATE TABLE capacity_counters (
  kind text NOT NULL CHECK(kind IN ('api','mcp','connector')),
  scope_key text NOT NULL,
  workspace_id uuid REFERENCES workspaces(id) ON DELETE CASCADE,
  instance_id uuid,
  window_start timestamptz NOT NULL DEFAULT clock_timestamp(),
  used integer NOT NULL DEFAULT 0 CHECK(used>=0),
  PRIMARY KEY(kind,scope_key),
  FOREIGN KEY(workspace_id,instance_id) REFERENCES mcp_instances(workspace_id,id) ON DELETE CASCADE,
  CHECK(
    (scope_key='global' AND workspace_id IS NULL AND instance_id IS NULL) OR
    (workspace_id IS NOT NULL AND instance_id IS NULL AND scope_key='workspace:'||workspace_id::text) OR
    (workspace_id IS NOT NULL AND instance_id IS NOT NULL AND scope_key='instance:'||instance_id::text)
  )
);
CREATE TABLE capacity_leases (
  id uuid NOT NULL,
  kind text NOT NULL,
  scope_key text NOT NULL,
  expires_at timestamptz NOT NULL,
  PRIMARY KEY(id,kind,scope_key),
  FOREIGN KEY(kind,scope_key) REFERENCES capacity_counters(kind,scope_key) ON DELETE CASCADE
);
CREATE INDEX capacity_leases_scope_expiry ON capacity_leases(kind,scope_key,expires_at);
