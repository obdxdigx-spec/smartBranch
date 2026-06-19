CREATE TABLE agents (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  username      VARCHAR(50) UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  role          VARCHAR(20) NOT NULL DEFAULT 'agent',
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
-- Demo agent is seeded idempotently by agent.auth.ensureSeedAgent() at startup (Task 7),
-- so the scrypt hash format stays owned by the application code.
