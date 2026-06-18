-- apps/api/src/db/migrations/V2__create_otp_attempts.sql
-- OTP lockout tracking persisted to DB as fallback to Redis
CREATE TABLE otp_attempts (
  mobile      VARCHAR(20) PRIMARY KEY,
  attempts    INT NOT NULL DEFAULT 0,
  locked_until TIMESTAMPTZ,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
