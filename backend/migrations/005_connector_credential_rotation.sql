ALTER TABLE connectors ADD COLUMN credential_generation integer NOT NULL DEFAULT 1 CHECK(credential_generation > 0);
ALTER TABLE connectors ADD COLUMN credential_rotated_at timestamptz;

-- One current receipt per connector; a previous credential can only retry this
-- exact rotation, never upload observations or create another rotation.
CREATE TABLE connector_rotation_receipts (
  workspace_id uuid NOT NULL, connector_id uuid NOT NULL, rotation_id uuid NOT NULL,
  previous_hash text NOT NULL, next_hash text NOT NULL,
  generation integer NOT NULL CHECK(generation > 1),
  valid_until timestamptz NOT NULL DEFAULT clock_timestamp() + interval '10 minutes',
  PRIMARY KEY(workspace_id,connector_id),
  FOREIGN KEY(workspace_id,connector_id) REFERENCES connectors(workspace_id,id)
);

-- Machine actions are attributed to the connector, not its human enroller.
-- Append only for the runtime role; no credentials or request payloads here.
CREATE TABLE connector_credential_events (
  workspace_id uuid NOT NULL, connector_id uuid NOT NULL, id uuid NOT NULL,
  rotation_id uuid NOT NULL, generation integer NOT NULL CHECK(generation > 1),
  expires_at timestamptz NOT NULL, occurred_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(workspace_id,id), UNIQUE(workspace_id,connector_id,generation),
  FOREIGN KEY(workspace_id,connector_id) REFERENCES connectors(workspace_id,id)
);
