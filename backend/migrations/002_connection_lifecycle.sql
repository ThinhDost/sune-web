ALTER TABLE connections ADD COLUMN revision integer NOT NULL DEFAULT 1 CHECK (revision > 0);
ALTER TABLE connections ADD COLUMN created_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE connections ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE connections ADD COLUMN capabilities jsonb NOT NULL DEFAULT '[]';
UPDATE connections SET capabilities='["get_server_status","get_online_players","read_console_logs"]' WHERE provenance='fixture' AND state='ready';
ALTER TABLE connections ADD CONSTRAINT connection_binding_positive CHECK (binding_version > 0);

-- References are metadata provisioned by a trusted adapter, never client-supplied secrets.
CREATE TABLE host_credential_refs (
  workspace_id uuid NOT NULL REFERENCES workspaces(id),
  id uuid NOT NULL,
  state text NOT NULL CHECK (state IN ('active','revoked')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id,id),
  UNIQUE (id)
);

CREATE TABLE connection_checks (
  workspace_id uuid NOT NULL,
  connection_id uuid NOT NULL,
  id uuid NOT NULL,
  binding_version integer NOT NULL CHECK (binding_version > 0),
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  state text NOT NULL CHECK (state IN ('checking','succeeded','failed','cancelled')),
  external_server_id text,
  capabilities jsonb NOT NULL DEFAULT '[]',
  provenance text NOT NULL CHECK (provenance IN ('adapter','fixture')),
  error_code text,
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  valid_until timestamptz,
  PRIMARY KEY (workspace_id,id),
  UNIQUE (id),
  FOREIGN KEY (workspace_id,connection_id) REFERENCES connections(workspace_id,id)
);
CREATE UNIQUE INDEX connection_one_running_check ON connection_checks(workspace_id,connection_id) WHERE state='checking';

ALTER TABLE mcp_instances ADD COLUMN binding_version integer NOT NULL DEFAULT 1 CHECK (binding_version > 0);
UPDATE mcp_instances i SET binding_version=c.binding_version
  FROM servers s JOIN connections c ON (c.workspace_id,c.id)=(s.workspace_id,s.connection_id)
  WHERE (i.workspace_id,i.server_id)=(s.workspace_id,s.id);
ALTER TABLE audit_events ADD COLUMN resource_type text;
ALTER TABLE audit_events ADD COLUMN resource_id uuid;
