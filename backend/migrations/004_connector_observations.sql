CREATE TABLE connector_enrollments (
  workspace_id uuid NOT NULL,
  connection_id uuid NOT NULL,
  id uuid NOT NULL,
  issuer_id uuid NOT NULL REFERENCES users(id),
  binding_version integer NOT NULL CHECK(binding_version>0),
  code_hash text NOT NULL UNIQUE,
  encrypted_code text,
  expires_at timestamptz NOT NULL DEFAULT now()+interval '10 minutes',
  consumed_at timestamptz,
  revoked_at timestamptz,
  PRIMARY KEY(workspace_id,id), UNIQUE(id),
  FOREIGN KEY(workspace_id,connection_id) REFERENCES connections(workspace_id,id)
);
CREATE TABLE connectors (
  workspace_id uuid NOT NULL,
  connection_id uuid NOT NULL,
  id uuid NOT NULL,
  deployment_id uuid NOT NULL,
  binding_version integer NOT NULL CHECK(binding_version>0),
  credential_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL DEFAULT now()+interval '7 days',
  state text NOT NULL CHECK(state IN ('active','revoked')),
  sequence bigint NOT NULL DEFAULT 0 CHECK(sequence>=0),
  PRIMARY KEY(workspace_id,id), UNIQUE(id), UNIQUE(workspace_id,connection_id),
  FOREIGN KEY(workspace_id,connection_id) REFERENCES connections(workspace_id,id)
);
CREATE TABLE connector_reports (
  workspace_id uuid NOT NULL,
  connector_id uuid NOT NULL,
  body jsonb NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  last_observed_at timestamptz,
  PRIMARY KEY(workspace_id,connector_id),
  FOREIGN KEY(workspace_id,connector_id) REFERENCES connectors(workspace_id,id)
);
ALTER TABLE observations ADD COLUMN binding_version integer NOT NULL DEFAULT 1 CHECK(binding_version>0);
