CREATE TABLE applications (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  applicant_mobile   VARCHAR(20) NOT NULL,
  customer_id        VARCHAR(50),
  product_type       VARCHAR(50) NOT NULL,
  status             VARCHAR(20) NOT NULL DEFAULT 'draft',
  kyc_tier           SMALLINT NOT NULL,
  personal_details   JSONB NOT NULL DEFAULT '{}',
  assigned_agent_id  UUID,
  cbs_account_number VARCHAR(50),
  ml_summary         JSONB,
  rejection_reason   TEXT,
  channel            VARCHAR(20) NOT NULL,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX applications_status_idx ON applications (status);
CREATE INDEX applications_mobile_idx ON applications (applicant_mobile);
