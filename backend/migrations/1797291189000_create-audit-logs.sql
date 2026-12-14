-- Up Migration
CREATE TABLE audit_logs (
    log_id BIGSERIAL PRIMARY KEY,
    actor_type VARCHAR(20) NOT NULL CHECK (actor_type IN ('user','service','system')),
    actor_id INTEGER REFERENCES users(user_id) ON DELETE SET NULL,
    actor_role VARCHAR(30),
    action VARCHAR(100) NOT NULL,
    entity_type VARCHAR(50) NOT NULL,
    entity_id INTEGER NOT NULL,
    old_values JSONB,
    new_values JSONB,
    metadata JSONB,
    reason VARCHAR(500),
    request_id UUID NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX audit_entity_idx ON audit_logs(entity_type, entity_id, created_at DESC, log_id DESC);
CREATE INDEX audit_actor_idx ON audit_logs(actor_id, created_at DESC);
CREATE INDEX audit_action_idx ON audit_logs(action, created_at DESC);
CREATE INDEX audit_time_idx ON audit_logs(created_at DESC, log_id DESC);
CREATE INDEX audit_request_idx ON audit_logs(request_id);

-- Down Migration
DROP TABLE audit_logs;
