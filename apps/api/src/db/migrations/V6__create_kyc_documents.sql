CREATE TABLE kyc_documents (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id UUID NOT NULL REFERENCES applications(id),
  doc_type       VARCHAR(20) NOT NULL,
  ciphertext     BYTEA NOT NULL,
  iv             BYTEA NOT NULL,
  auth_tag       BYTEA NOT NULL,
  mime_type      VARCHAR(50) NOT NULL,
  ocr_result     JSONB,
  confidence     NUMERIC(5,2),
  verify_status  VARCHAR(20) NOT NULL DEFAULT 'pending',
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX kyc_documents_application_idx ON kyc_documents (application_id);
