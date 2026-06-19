-- apps/api/src/db/migrations/V4__create_service_requests.sql
CREATE TABLE service_requests (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reference_number VARCHAR(20) UNIQUE NOT NULL,
  customer_id      VARCHAR(50) NOT NULL,
  account_id       VARCHAR(50) NOT NULL,
  operation_type   VARCHAR(50) NOT NULL,
  status           VARCHAR(20) NOT NULL DEFAULT 'pending',
  request_data     JSONB NOT NULL,
  channel          VARCHAR(20) NOT NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX service_requests_customer_id_idx ON service_requests (customer_id);
CREATE INDEX service_requests_status_idx ON service_requests (status);
