-- Existing read grants stay read-only. Reauthorization must explicitly request writes.
ALTER TABLE agent_grants ADD COLUMN scopes text[] NOT NULL DEFAULT ARRAY['mcp:read']::text[]
  CHECK (scopes @> ARRAY['mcp:read']::text[] AND scopes <@ ARRAY['mcp:read','mcp:write']::text[]);

CREATE TABLE operations (
  workspace_id uuid NOT NULL, id uuid NOT NULL, server_id uuid NOT NULL, instance_id uuid NOT NULL,
  connection_id uuid NOT NULL, connector_id uuid NOT NULL, deployment_id uuid NOT NULL,
  binding_version integer NOT NULL CHECK(binding_version>0), policy_revision integer NOT NULL CHECK(policy_revision>0),
  grant_id uuid NOT NULL, grant_revision integer NOT NULL CHECK(grant_revision>0), requester_id uuid NOT NULL REFERENCES users(id),
  client_id text NOT NULL, request_key uuid NOT NULL, tool text NOT NULL CHECK(tool IN ('send_message','save_world')),
  arguments jsonb NOT NULL, payload_hash text NOT NULL CHECK(length(payload_hash)=64),
  state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','approved','rejected','canceled','executing','succeeded','failed','unknown','expired')),
  revision integer NOT NULL DEFAULT 1 CHECK(revision>0), created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz NOT NULL DEFAULT clock_timestamp()+interval '10 minutes',
  approver_id uuid REFERENCES users(id), approval_hash text, approved_at timestamptz,
  result_code text, finished_at timestamptz,
  PRIMARY KEY(workspace_id,id), UNIQUE(id), UNIQUE(workspace_id,grant_id,request_key),
  FOREIGN KEY(workspace_id,server_id) REFERENCES servers(workspace_id,id),
  FOREIGN KEY(workspace_id,instance_id) REFERENCES mcp_instances(workspace_id,id),
  FOREIGN KEY(workspace_id,connection_id) REFERENCES connections(workspace_id,id),
  FOREIGN KEY(workspace_id,connector_id) REFERENCES connectors(workspace_id,id),
  FOREIGN KEY(workspace_id,grant_id) REFERENCES agent_grants(workspace_id,id),
  CHECK ((approver_id IS NULL AND approval_hash IS NULL AND approved_at IS NULL) OR
    (approver_id IS NOT NULL AND approval_hash=payload_hash AND approved_at IS NOT NULL))
);
CREATE INDEX operations_server_history ON operations(workspace_id,server_id,created_at,id);

-- The approval and this durable dispatch intent are committed in one transaction.
CREATE TABLE operation_outbox (
  workspace_id uuid NOT NULL, operation_id uuid NOT NULL, connector_id uuid NOT NULL,
  state text NOT NULL DEFAULT 'queued' CHECK(state IN ('queued','executing','succeeded','failed','unknown','canceled')),
  execution_id uuid, started_at timestamptz, deadline timestamptz, finished_at timestamptz, result_code text,
  PRIMARY KEY(workspace_id,operation_id),
  FOREIGN KEY(workspace_id,operation_id) REFERENCES operations(workspace_id,id),
  FOREIGN KEY(workspace_id,connector_id) REFERENCES connectors(workspace_id,id),
  CHECK((execution_id IS NULL AND started_at IS NULL AND deadline IS NULL) OR
    (execution_id IS NOT NULL AND started_at IS NOT NULL AND deadline IS NOT NULL))
);
CREATE INDEX operation_outbox_delivery ON operation_outbox(workspace_id,connector_id,state);

-- Append only, including machine events. No bearer token, password or raw RCON reply.
CREATE TABLE operation_events (
  workspace_id uuid NOT NULL, id uuid NOT NULL, operation_id uuid NOT NULL,
  actor_kind text NOT NULL CHECK(actor_kind IN ('agent','human','connector','system')),
  actor_id text NOT NULL, event text NOT NULL, code text, occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(workspace_id,id), FOREIGN KEY(workspace_id,operation_id) REFERENCES operations(workspace_id,id)
);
