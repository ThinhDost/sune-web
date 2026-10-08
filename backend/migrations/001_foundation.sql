CREATE TABLE users (
  id uuid PRIMARY KEY, display_name text NOT NULL CHECK(length(display_name) BETWEEN 1 AND 100), created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE identities (
  issuer text NOT NULL, subject text NOT NULL, user_id uuid NOT NULL REFERENCES users(id), PRIMARY KEY(issuer,subject)
);
CREATE TABLE sessions (
  token_hash text PRIMARY KEY CHECK(length(token_hash)=64), user_id uuid NOT NULL REFERENCES users(id), csrf_token text NOT NULL,
  expires_at timestamptz NOT NULL, revoked_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sessions_user_idx ON sessions(user_id);
CREATE TABLE oidc_flows (
  state_hash text PRIMARY KEY, browser_hash text NOT NULL, encrypted_payload text NOT NULL, expires_at timestamptz NOT NULL
);
CREATE TABLE workspaces (
  id uuid PRIMARY KEY, name text NOT NULL CHECK(length(name) BETWEEN 1 AND 80), revision integer NOT NULL DEFAULT 1 CHECK(revision>0), created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE memberships (
  workspace_id uuid NOT NULL REFERENCES workspaces(id), user_id uuid NOT NULL REFERENCES users(id),
  role text NOT NULL CHECK(role IN ('owner','admin','operator','viewer')), PRIMARY KEY(workspace_id,user_id)
);
CREATE TABLE connections (
  workspace_id uuid NOT NULL REFERENCES workspaces(id), id uuid NOT NULL, host_type text NOT NULL CHECK(host_type IN ('panel','vps','rcon')),
  mode text NOT NULL CHECK(mode IN ('existing_mcp','connector')), endpoint text, credential_ref text,
  state text NOT NULL CHECK(state IN ('draft','checking','ready','unreachable','revoked')), binding_version integer NOT NULL DEFAULT 1,
  provenance text NOT NULL CHECK(provenance IN ('adapter','fixture')), PRIMARY KEY(workspace_id,id), UNIQUE(id),
  CHECK((mode='connector' AND endpoint IS NULL AND credential_ref IS NULL) OR (mode='existing_mcp' AND endpoint IS NOT NULL))
);
CREATE TABLE servers (
  workspace_id uuid NOT NULL REFERENCES workspaces(id), id uuid NOT NULL, name text NOT NULL CHECK(length(name) BETWEEN 1 AND 48), normalized_name text NOT NULL,
  connection_id uuid NOT NULL, external_server_id text NOT NULL, revision integer NOT NULL DEFAULT 1 CHECK(revision>0), created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(workspace_id,id), UNIQUE(id), UNIQUE(workspace_id,normalized_name), UNIQUE(workspace_id,connection_id),
  FOREIGN KEY(workspace_id,connection_id) REFERENCES connections(workspace_id,id)
);
CREATE TABLE policies (
  workspace_id uuid NOT NULL, server_id uuid NOT NULL, revision integer NOT NULL DEFAULT 1 CHECK(revision>0), rules jsonb NOT NULL,
  PRIMARY KEY(workspace_id,server_id), FOREIGN KEY(workspace_id,server_id) REFERENCES servers(workspace_id,id)
);
CREATE TABLE observations (
  workspace_id uuid NOT NULL, server_id uuid NOT NULL, payload jsonb NOT NULL, players jsonb NOT NULL DEFAULT '[]',
  observed_at timestamptz NOT NULL, received_at timestamptz NOT NULL DEFAULT now(), source_kind text NOT NULL CHECK(source_kind IN ('adapter','fixture')),
  connection_state text NOT NULL CHECK(connection_state IN ('connected','unreachable','unauthorized','revoked')), PRIMARY KEY(workspace_id,server_id),
  FOREIGN KEY(workspace_id,server_id) REFERENCES servers(workspace_id,id)
);
CREATE TABLE console_entries (
  workspace_id uuid NOT NULL, server_id uuid NOT NULL, id uuid NOT NULL, sequence bigint GENERATED ALWAYS AS IDENTITY,
  occurred_at timestamptz NOT NULL DEFAULT now(), type text NOT NULL CHECK(type IN ('INPUT','INFO','WARNING','SUCCESS','ERROR')), text text NOT NULL,
  PRIMARY KEY(workspace_id,id), FOREIGN KEY(workspace_id,server_id) REFERENCES servers(workspace_id,id)
);
CREATE TABLE mcp_instances (
  workspace_id uuid NOT NULL, id uuid NOT NULL, server_id uuid NOT NULL, state text NOT NULL CHECK(state IN ('draft','provisioning','ready','suspended','revoked')),
  revision integer NOT NULL DEFAULT 1, tool_registry_version text NOT NULL DEFAULT '1', created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(workspace_id,id), UNIQUE(id), FOREIGN KEY(workspace_id,server_id) REFERENCES servers(workspace_id,id)
);
CREATE UNIQUE INDEX instances_active_server_idx ON mcp_instances(workspace_id,server_id) WHERE state<>'revoked';
CREATE TABLE workspace_entitlements (
  workspace_id uuid PRIMARY KEY REFERENCES workspaces(id), instance_limit integer NOT NULL CHECK(instance_limit>=0), plan_version text NOT NULL,
  status text NOT NULL CHECK(status IN ('active','suspended'))
);
CREATE TABLE idempotency_records (
  principal_id uuid NOT NULL REFERENCES users(id), method text NOT NULL, path text NOT NULL, key text NOT NULL, body_hash text NOT NULL,
  resource_id uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL DEFAULT (now()+interval '24 hours'),
  PRIMARY KEY(principal_id,method,path,key)
);
CREATE TABLE audit_events (
  workspace_id uuid NOT NULL REFERENCES workspaces(id), id uuid NOT NULL, actor_id uuid NOT NULL REFERENCES users(id), action text NOT NULL,
  request_id text NOT NULL, occurred_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(workspace_id,id)
);
CREATE INDEX console_entries_server_idx ON console_entries(workspace_id,server_id,sequence);
CREATE INDEX servers_workspace_idx ON servers(workspace_id,id);
