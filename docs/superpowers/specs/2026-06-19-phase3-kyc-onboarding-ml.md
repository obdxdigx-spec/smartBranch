# SmartBranch Phase 3 — KYC / Digital Onboarding (Tier 1 + Tier 2) + ML Service

**Date:** 2026-06-19
**Status:** Approved
**Builds on:** Phase 1 (CBS Adapter, Auth, Audit), Phase 2 (WhatsApp channel, Conversation Engine, Banking + Service Requests)

---

## 1. Scope

Phase 3 delivers digital account opening with KYC Tier 1 (manual staff review) and Tier 2 (OCR + face-match + liveness, auto-approve above a confidence threshold), backed by a new Python ML microservice. A prospective customer can open an account end-to-end via the onboarding REST API or a WhatsApp conversation: supply personal details, upload an ID document and a selfie, and either be auto-approved (Tier 2) or land in an agent review queue (Tier 1 / Tier 2 escalation). Bank agents act on applications through authenticated REST endpoints; on approval the account is created in the CBS and the number is sent to the customer.

**In scope:**
- New Python FastAPI **ML Service** (own container), mock-first / real-ready: `/ocr`, `/classify`, `/face-match`, `/liveness`, `/fraud-check`, each returning a 0–100 confidence. Deterministic stub engine selected by `ML_ENGINE=stub` (default); `real` engine ships as a skeleton with integration points, not wired in Phase 3.
- New Node **KYC / Onboarding module**: application lifecycle, encrypted document storage, synchronous tier processing (calls ML + CBS), customer onboarding REST API.
- New Node **Agent module**: minimal agent authentication (login → agent-scoped JWT with `role:'agent'`) + KYC review REST endpoints (queue, view, approve, reject). **No review UI** — that is Phase 5.
- **WhatsApp onboarding flow** reusing the Phase 2 conversation engine, including image-message handling and Meta media download.
- `openAccount` added to the `CBSAdapter` interface + Mock + Flexcube.
- Three Flyway migrations (`applications`, `kyc_documents`, `agents`); a new `ml-service` in Docker Compose.

**Out of scope (later phases):**
- Video KYC / Tier 3 (Phase 4)
- Branch Tablet UI (Phase 4)
- Full Back-Office Portal UI, agent RBAC beyond a single `agent` role, SLA timers, escalations (Phase 5)
- Real ML model integration (EasyOCR / DeepFace / liveness models) — skeleton only in Phase 3
- Re-KYC of existing customers
- BSP onboarding adapters (Phase 6)

---

## 2. Architecture

Synchronous processing within the modular monolith. On submit, the KYC service calls the ML endpoints in sequence via a single `MLClient` interface, aggregates confidences, applies the bank threshold, and either auto-approves (Tier 2 → CBS `openAccount`) or routes to the agent queue. The `MLClient` is isolated behind one interface so a future move to async/queued processing (when real heavy models arrive) is a localized change.

```
apps/
├── api/  (existing Node monolith)
│   └── src/
│       ├── adapters/
│       │   ├── cbs/                       ← + openAccount() on CBSAdapter, MockAdapter, FlexcubeAdapter
│       │   └── ml/                        ← NEW
│       │       ├── MLClient.ts            ← interface + result types
│       │       └── HttpMLClient.ts        ← calls ml-service over internal HTTP (axios)
│       ├── modules/
│       │   ├── kyc/                       ← NEW
│       │   │   ├── kyc.types.ts           ← Application, Document, status/tier enums
│       │   │   ├── documents.service.ts   ← encrypt+store / fetch+decrypt blobs
│       │   │   ├── tier.processor.ts      ← orchestrates ML, applies thresholds, decides
│       │   │   ├── kyc.service.ts         ← application lifecycle (create/update/submit/status)
│       │   │   └── kyc.router.ts          ← customer onboarding REST API
│       │   ├── agent/                     ← NEW
│       │   │   ├── agent.auth.ts          ← login → agent JWT {agentId, role:'agent'}
│       │   │   ├── agent.middleware.ts    ← verifies agent JWT + role
│       │   │   └── kyc-review.router.ts   ← queue / view / documents / approve / reject
│       │   └── conversation/flows/
│       │       └── onboarding.flow.ts     ← NEW WhatsApp onboarding FSM (requiresAuth:false)
│       ├── shared/crypto.ts               ← + encryptBuffer() / decryptBuffer() (AES-256-GCM on Buffers)
│       ├── modules/whatsapp/              ← + image-message normalize + downloadMedia()
│       └── db/migrations/                 ← V5 applications, V6 kyc_documents, V7 agents
└── ml-service/  ← NEW Python FastAPI container
    ├── app/
    │   ├── main.py                        ← FastAPI app + router registration
    │   ├── routers/{ocr,classify,face_match,liveness,fraud_check}.py
    │   ├── engine/__init__.py             ← engine selector (ML_ENGINE)
    │   ├── engine/stub.py                 ← deterministic stub
    │   ├── engine/real.py                 ← skeleton (NotImplemented integration points)
    │   └── schemas.py                     ← request/response models (pydantic)
    ├── tests/                             ← pytest
    ├── requirements.txt
    └── Dockerfile
docker-compose.yml                         ← + ml-service (internal only, no published port)
```

**Module boundaries.** KYC owns its schema; it reaches ML only through `MLClient` and CBS only through `CBSAdapter`. The agent module acts on applications solely through `kyc.service`. The ML service is reachable only on the internal Docker network.

---

## 3. Data Model

### 3.1 `V5__create_applications.sql`

```sql
CREATE TABLE applications (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  applicant_mobile   VARCHAR(20) NOT NULL,
  customer_id        VARCHAR(50),                      -- null until/unless linked in CBS
  product_type       VARCHAR(50) NOT NULL,
  status             VARCHAR(20) NOT NULL DEFAULT 'draft',  -- draft|submitted|under_review|approved|rejected
  kyc_tier           SMALLINT NOT NULL,                -- 1 | 2 (Phase 3)
  personal_details   JSONB NOT NULL DEFAULT '{}',
  assigned_agent_id  UUID,
  cbs_account_number VARCHAR(50),                      -- set on approval
  ml_summary         JSONB,                            -- aggregated check results + confidences
  rejection_reason   TEXT,
  channel            VARCHAR(20) NOT NULL,             -- whatsapp | api
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX applications_status_idx ON applications (status);
CREATE INDEX applications_mobile_idx ON applications (applicant_mobile);
```

### 3.2 `V6__create_kyc_documents.sql`

```sql
CREATE TABLE kyc_documents (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id UUID NOT NULL REFERENCES applications(id),
  doc_type       VARCHAR(20) NOT NULL,        -- aadhaar|pan|passport|dl|utility_bill|selfie
  ciphertext     BYTEA NOT NULL,
  iv             BYTEA NOT NULL,
  auth_tag       BYTEA NOT NULL,
  mime_type      VARCHAR(50) NOT NULL,
  ocr_result     JSONB,
  confidence     NUMERIC(5,2),
  verify_status  VARCHAR(20) NOT NULL DEFAULT 'pending',  -- pending|verified|mismatch|unclear
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX kyc_documents_application_idx ON kyc_documents (application_id);
```

### 3.3 `V7__create_agents.sql`

```sql
CREATE TABLE agents (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  username      VARCHAR(50) UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  role          VARCHAR(20) NOT NULL DEFAULT 'agent',
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
-- Seeded with one demo agent (scrypt hash) via a migration INSERT or a seed step documented in the plan.
```

### 3.4 Document encryption

Add to `shared/crypto.ts`:
```typescript
export function encryptBuffer(plain: Buffer): { ciphertext: Buffer; iv: Buffer; authTag: Buffer }
export function decryptBuffer(ciphertext: Buffer, iv: Buffer, authTag: Buffer): Buffer
```
AES-256-GCM with the existing `ENCRYPTION_KEY`. `documents.service.ts` is the only consumer; it encrypts on store and decrypts on read (agent view endpoint, ML calls).

---

## 4. ML Service

### 4.1 Endpoints (FastAPI)

All accept JSON with base64-encoded image(s); all return a `confidence` field (0–100).

```
POST /ocr          { image }                  → { fields:{name,dob,idNumber,address}, rawText, confidence }
POST /classify     { image }                  → { docType, confidence }
POST /face-match   { selfie, idPhoto }        → { match: bool, confidence }
POST /liveness     { selfie }                 → { live: bool, confidence }
POST /fraud-check  { docs:[...] }             → { duplicate: bool, matches:[], confidence }
GET  /health                                  → { status:'ok' }
```

### 4.2 Engine selection & stub behavior

- `ML_ENGINE=stub` (default) → deterministic stub: returns high confidence (default 95) and plausible echoed fields, so a complete Tier-2 application auto-approves.
- Every request may carry an optional `_stub: { confidence: N, match?, live?, duplicate? }` directive. The **stub** honors it (to force escalation paths in tests/demos); the **real** engine ignores it entirely.
- `ML_ENGINE=real` → skeleton module; endpoints raise a clear "real engine not wired (Phase 3)" error. Not used in Phase 3 deployment or tests.

### 4.3 Node `MLClient`

```typescript
export interface MLClient {
  ocr(image: Buffer): Promise<{ fields: OcrFields; rawText: string; confidence: number }>
  classify(image: Buffer): Promise<{ docType: string; confidence: number }>
  faceMatch(selfie: Buffer, idPhoto: Buffer): Promise<{ match: boolean; confidence: number }>
  liveness(selfie: Buffer): Promise<{ live: boolean; confidence: number }>
  fraudCheck(docs: Buffer[]): Promise<{ duplicate: boolean; matches: string[]; confidence: number }>
}
```
`HttpMLClient` base64-encodes buffers and POSTs to `ML_SERVICE_URL`. Node tests use an in-process fake implementing `MLClient` (no network).

---

## 5. Tier Processing & State Machine

```
draft ──submit──> [tier.processor] ──> approved (Tier 2 auto)
                                    └─> under_review ──agent──> approved | rejected
```

On **submit** (`tier.processor.process(application)`), keyed by the product's configured tier:

- **Tier 1** → `under_review` (agent queue). No ML decision (ML may still run to pre-fill OCR for the agent, but does not auto-decide).
- **Tier 2** → run `classify` per doc, `ocr` on the ID, `faceMatch(selfie, idPhoto)`, `liveness(selfie)`, `fraudCheck(all docs)`. **Auto-approve iff** `ocr.confidence ≥ ocrMin` AND `faceMatch.match && faceMatch.confidence ≥ faceMatchMin` AND `liveness.live && liveness.confidence ≥ livenessMin` AND `!fraudCheck.duplicate`. On auto-approve → CBS `openAccount` → `approved`, set `cbs_account_number`, notify customer. Otherwise → `under_review`, store `ml_summary` with the failing check(s).

**Config** (`config/index.ts`, env-overridable):
- `productTiers`: map product → tier (default `{ savings: 2, current: 1 }`)
- `kycThresholds`: `{ ocrMin: 80, faceMatchMin: 80, livenessMin: 80 }`
- `ML_ENGINE` (default `stub`), `ML_SERVICE_URL` (default `http://ml-service:8000`)

**CBS `openAccount`** added to the `CBSAdapter` interface:
```typescript
openAccount(req: OpenAccountRequest): Promise<{ accountNumber: string }>
// OpenAccountRequest = { applicantMobile, productType, personalDetails }
```
MockAdapter generates a deterministic new account number (and may expose it via `getAccounts`). FlexcubeAdapter implements a web-service stub.

---

## 6. Agent Module

All endpoints require a valid agent JWT (`role:'agent'`), verified by `agent.middleware`. All actions audit-logged (`actorType:'agent'`, `actorId=agentId`).

```
POST /api/v1/agent/auth/login             { username, password } → { token }
GET  /api/v1/agent/kyc/queue              → applications with status='under_review', oldest first
GET  /api/v1/agent/kyc/:id                → application + personal_details + ml_summary + document list (metadata + ocr)
GET  /api/v1/agent/kyc/:id/documents/:docId → decrypted image bytes (Content-Type from mime_type)
POST /api/v1/agent/kyc/:id/approve        → CBS openAccount → status=approved, set account number, notify
POST /api/v1/agent/kyc/:id/reject         { reason } → status=rejected (reason mandatory), notify
```

Agent auth: `agents` table seeded with one demo agent; password hashed with Node `crypto.scrypt` (no new dependency). Login issues a JWT signed with the existing `JWT_SECRET` carrying `{ agentId, role:'agent' }`. The existing customer `authMiddleware` and the agent middleware are distinct; an agent token is rejected by customer routes and vice versa (role check).

---

## 7. Channels

### 7.1 Customer onboarding REST API

A new applicant has no CBS account, so Phase-1 "look up by registered mobile" OTP does not apply. Onboarding verifies ownership of the supplied number with its own OTP (reusing `otpService`).

```
POST /api/v1/onboarding/start          { mobile, productType } → creates draft, sends OTP, returns { applicationId }
POST /api/v1/onboarding/:id/verify-otp { otp }                 → { token }  (onboarding JWT: {applicationId, scope:'onboarding'})
PUT  /api/v1/onboarding/:id            { personalDetails }     [onboarding JWT]
POST /api/v1/onboarding/:id/documents  { docType, mimeType, base64 } [onboarding JWT] → stores encrypted; optional OCR pre-fill
POST /api/v1/onboarding/:id/submit                              [onboarding JWT] → runs tier.processor
GET  /api/v1/onboarding/:id/status                              [onboarding JWT] → { status, cbsAccountNumber?, rejectionReason? }
```

An `onboardingMiddleware` validates the onboarding-scoped JWT and that it matches `:id`.

### 7.2 WhatsApp onboarding flow

New `onboarding.flow` (`requiresAuth:false`), reachable from a new main-menu row "Open Account" (`menu_open_account`). FSM:

```
start            → choose product (buttons)            → await_name
await_name       → text                                → await_dob
await_dob        → text (DD/MM/YYYY)                    → await_address
await_address    → text                                → await_id_doc
await_id_doc     → image (ID)  → downloadMedia+store    → await_selfie
await_selfie     → image (selfie) → downloadMedia+store → await_confirm (show OCR pre-fill)
await_confirm    → button YES → create+submit application (channel='whatsapp', applicant_mobile = msg.from)
                              → reply: account number (auto-approve) OR reference + "under review"
                 → button NO  → cancel → idle
```

WhatsApp layer additions:
- `NormalizedMessage` gains `type:'image'` with `mediaId`.
- `MetaCloudAdapter.normalize` emits image messages; `MetaCloudAdapter.downloadMedia(mediaId): Promise<{ buffer, mimeType }>` fetches media metadata then bytes from Meta (global `fetch`).
- The onboarding flow stores documents via `documents.service` and submits via `kyc.service`, reusing the same tier processing as the REST path.

---

## 8. Testing

**Node (jest, existing mocked-redis/PG-pool pattern):**
- `tier.processor` with an in-process fake `MLClient`: auto-approves on high confidence; escalates on low confidence / `match:false` / `live:false` / `duplicate:true`.
- `documents.service`: `encryptBuffer`→`decryptBuffer` round-trip returns original bytes; stored ciphertext ≠ plaintext.
- `kyc.router`: onboarding happy path (start→verify-otp→update→documents→submit→status); submit blocked without onboarding JWT.
- agent endpoints: login issues token; queue lists `under_review`; approve calls `openAccount` and sets `approved`; reject requires a reason.
- `onboarding.flow`: WhatsApp FSM traverses product→details→ID image→selfie→confirm→submitted, including the image-message branch; cancel path resets to idle.
- Mock `openAccount` returns a new account number.

**Python (pytest):** each endpoint returns the documented shape with default high confidence; the `_stub:{confidence:N}` directive forces low confidence; `/health` returns ok.

Full Node suite + `tsc --noEmit` stay green; ML container builds and its pytest suite passes.

---

## 9. Security

- KYC documents AES-256-GCM encrypted at rest (`ENCRYPTION_KEY`); decrypted only inside agent-gated endpoints and internal ML calls; document bytes never logged.
- PII (name, DOB, ID number, address) masked in logs; reuse/extend the PII-masking logger.
- OTP gate before onboarding submit (REST); WhatsApp number serves as the applicant identity.
- Agent JWT is a distinct role from customer JWT; routes enforce the correct role.
- ML service is internal-only: no nginx route, no published port; reachable solely on the Docker network.
- Append-only audit log on every KYC and agent action (`actorType` extended to include `agent`).
- Mandatory reason on reject.

---

## 10. Deployment

- `docker-compose.yml` gains `ml-service` (build `./apps/ml-service`, **no published port**, attached to the internal network only). `api` receives `ML_SERVICE_URL=http://ml-service:8000` and `ML_ENGINE=stub`.
- nginx unchanged — the ML service is never exposed.
- Flyway runs migrations V5–V7 on startup.
- `.env.example` gains `ML_ENGINE`, `ML_SERVICE_URL`, and (optional) threshold / product-tier overrides; `jest.config.ts` gains any new required-at-startup defaults; the ML service has its own test env.

---

## 11. Phased Delivery Context

Phase 3 covers KYC Tier 1 + Tier 2 and the ML service (stub engine). It explicitly excludes Video KYC / Tier 3 (Phase 4), Branch Tablet UI (Phase 4), the full Back-Office Portal UI + agent RBAC + SLA/escalation (Phase 5), real ML model integration, re-KYC, and BSP onboarding adapters (Phase 6). All applications requiring human review land as `under_review` for the Phase-5 portal to manage; Phase 3 provides agent REST endpoints so Tier 1 is functional end-to-end without that UI.
