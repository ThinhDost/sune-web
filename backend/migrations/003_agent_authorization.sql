CREATE TABLE agent_grants (
  workspace_id uuid NOT NULL,
  instance_id uuid NOT NULL,
  id uuid NOT NULL,
  user_id uuid NOT NULL REFERENCES users(id),
  client_id text NOT NULL,
  binding_version integer NOT NULL CHECK (binding_version > 0),
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  state text NOT NULL CHECK (state IN ('active','revoked')),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  PRIMARY KEY (workspace_id,id),
  UNIQUE (id),
  FOREIGN KEY (workspace_id,instance_id) REFERENCES mcp_instances(workspace_id,id)
);
CREATE INDEX agent_grants_by_instance ON agent_grants(workspace_id,instance_id);

-- Strong replay gate complements eventually consistent OAuth KV storage.
-- Only hashes are persisted; no code, consent handle or bearer token is stored here.
CREATE TABLE auth_exchange_guards (
  key_hash text PRIMARY KEY CHECK (length(key_hash)=64),
  user_id uuid REFERENCES users(id),
  used_at timestamptz,
  expires_at timestamptz NOT NULL DEFAULT now()+interval '8 days'
);
