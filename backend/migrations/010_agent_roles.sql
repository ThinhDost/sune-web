ALTER TABLE agent_grants
  ADD COLUMN agent_name text NULL CHECK (agent_name IS NULL OR (length(agent_name) BETWEEN 1 AND 48)),
  ADD COLUMN allowed_tiers text[] NOT NULL DEFAULT ARRAY['world','moderation','operator']
    CHECK (allowed_tiers <@ ARRAY['world','moderation','operator']::text[]);
