-- apps/api/src/db/migrations/V3__create_audit_log.sql
CREATE TABLE audit_log (
  id          BIGSERIAL PRIMARY KEY,
  event_time  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  actor_type  VARCHAR(20) NOT NULL,  -- 'customer' | 'agent' | 'system'
  actor_id    VARCHAR(100),
  module      VARCHAR(50) NOT NULL,
  operation   VARCHAR(100) NOT NULL,
  resource_id VARCHAR(100),
  status      VARCHAR(20) NOT NULL,  -- 'success' | 'failure'
  metadata    JSONB
);

-- Append-only enforced by revoke at application level; index for audit queries
CREATE INDEX idx_audit_actor ON audit_log(actor_id, event_time DESC);
CREATE INDEX idx_audit_operation ON audit_log(operation, event_time DESC);

-- Prevent DELETE on this table (enforced at DB user level — document in runbook)
