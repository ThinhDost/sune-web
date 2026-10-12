-- Operator maintenance remains separate from the API runtime role.
CREATE INDEX sessions_expiry ON sessions(expires_at);
CREATE INDEX sessions_revoked ON sessions(revoked_at) WHERE revoked_at IS NOT NULL;
CREATE INDEX flows_expiry ON oidc_flows(expires_at);
CREATE INDEX idempotency_expiry ON idempotency_records(expires_at);
CREATE INDEX auth_guards_expiry ON auth_exchange_guards(expires_at);
CREATE INDEX enrollments_expiry ON connector_enrollments(expires_at);
CREATE INDEX grants_expiry ON agent_grants(expires_at);
CREATE INDEX rotation_receipts_expiry ON connector_rotation_receipts(valid_until);
CREATE INDEX console_retention ON console_entries(occurred_at);
CREATE INDEX operations_pending_expiry ON operations(expires_at) WHERE state IN ('pending','approved');
CREATE INDEX outbox_execution_deadline ON operation_outbox(deadline) WHERE state='executing';
