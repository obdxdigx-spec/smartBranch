# SmartBranch Phase 2 — WhatsApp Channel + Banking Operations

**Date:** 2026-06-18  
**Status:** Approved  
**Builds on:** Phase 1 (CBS Adapter, Auth, Balance, Statement, Back-Office shell)

---

## 1. Scope

Phase 2 delivers the WhatsApp customer channel and the full set of banking operations. After this phase a customer can authenticate via OTP on WhatsApp, check balance, view statements (with PDF delivery), submit all service requests (cash withdrawal, cheque book, DD, stop cheque), and enquire on FDs and loans — entirely through WhatsApp buttons with no branch visit required.

**In scope:**
- WhatsApp webhook receiver (Meta Cloud API) with HMAC verification
- `WhatsAppAdapter` interface (BSP-ready abstraction; Meta is the only implementation in this phase)
- Conversation Engine — button/menu-driven FSM with Redis-backed session state
- Full Banking Operations: balance, mini-statement, full-statement PDF, FD enquiry, loan summary, all service request types
- Service requests DB table + reference number generation
- PDF statement generation (pdfmake — no headless browser)
- `getFDSummary` and `getLoanSummary` on CBSAdapter interface + Mock and Flexcube implementations

**Out of scope (later phases):**
- BSP adapters (Twilio, Gupshup, Kaleyra) — abstraction interface is defined here; implementations in Phase 6
- KYC / onboarding flows (Phase 3)
- Back-office approval queue UI (Phase 5 — service requests land in DB as `pending`, visible to staff via existing back-office shell)
- NLP / free-text intent classification — all flows are button/list-menu driven

---

## 2. Architecture Overview

```
Meta Cloud API
      │
      ▼
POST /webhook/whatsapp  (GET for verification challenge)
      │
      ▼
whatsapp.router.ts
      │  HMAC-SHA256 verify (X-Hub-Signature-256)
      ▼
whatsapp.service.ts
      │  MetaCloudAdapter.normalize() → NormalizedMessage
      ▼
ConversationEngine.handle(msg)
      │  load ConversationSession from Redis
      │  FlowRouter.next(session, msg) → { nextSession, outbound }
      │  save session to Redis (30-min TTL, refreshed on activity)
      ▼
WhatsAppSender.send(to, outbound)
      │  MetaCloudAdapter → graph.facebook.com
      ▼
Customer's WhatsApp
```

Flows that require CBS data call `createAdapter()` (existing singleton) — no new CBS wiring needed.

---

## 3. WhatsApp Channel Layer

### 3.1 Module structure

```
apps/api/src/modules/whatsapp/
  whatsapp.router.ts       ← Express router: POST + GET /webhook/whatsapp
  whatsapp.service.ts      ← HMAC verify, entry point to ConversationEngine
  adapters/
    WhatsAppAdapter.ts     ← interface
    MetaCloudAdapter.ts    ← Meta Cloud API implementation
  types.ts                 ← NormalizedMessage, OutboundMessage
```

### 3.2 New routes

```
POST /webhook/whatsapp      ← inbound messages from Meta
GET  /webhook/whatsapp      ← Meta hub.challenge verification
```

Registered in `apps/api/src/app.ts` at `/` (no `/api/v1` prefix — Meta requires a stable public URL).

### 3.3 HMAC verification

Every inbound POST must carry `X-Hub-Signature-256: sha256=<hex>`. Verified against raw request body using `WHATSAPP_WEBHOOK_SECRET`. Requests that fail verification return `401` immediately — no payload is processed.

The webhook route must receive the raw body before JSON parsing. In `app.ts`, apply `express.raw({ type: 'application/json' })` specifically on `/webhook/whatsapp` **before** the global `express.json()` middleware. The raw `Buffer` is stored on `req.body` and passed to the HMAC verifier. After verification, the route handler re-parses it with `JSON.parse(req.body.toString())`.

### 3.4 WhatsAppAdapter interface

```typescript
export interface WhatsAppAdapter {
  normalize(rawBody: unknown): NormalizedMessage | null
  sendText(to: string, body: string): Promise<void>
  sendButtons(to: string, body: string, buttons: Button[]): Promise<void>
  sendList(to: string, header: string, sections: ListSection[]): Promise<void>
  sendDocument(to: string, buffer: Buffer, filename: string, caption?: string): Promise<void>
}
```

### 3.5 NormalizedMessage

```typescript
export interface NormalizedMessage {
  from: string          // E.164 mobile number
  messageId: string
  type: 'text' | 'button_reply' | 'list_reply'
  text?: string         // for type='text'
  buttonId?: string     // for type='button_reply'
  listId?: string       // for type='list_reply'
  timestamp: number
}
```

### 3.6 New environment variables

```
WHATSAPP_PHONE_NUMBER_ID=   # Meta Cloud API phone number ID
WHATSAPP_ACCESS_TOKEN=      # Meta Cloud API system user token
WHATSAPP_VERIFY_TOKEN=      # Shared secret for hub.challenge GET verification
WHATSAPP_WEBHOOK_SECRET=    # HMAC secret for X-Hub-Signature-256
```

All four are required at startup. API fails fast if any is missing (same pattern as JWT_SECRET).

---

## 4. Conversation Engine

### 4.1 Module structure

```
apps/api/src/modules/conversation/
  conversation.engine.ts   ← handle(msg): entry point
  flow.router.ts           ← dispatch to flow by session.flowId
  session.service.ts       ← Redis get/set/delete for ConversationSession
  message.builder.ts       ← helpers: buildButtons(), buildList(), buildText()
  flows/
    idle.flow.ts
    auth.flow.ts
    balance.flow.ts
    mini-statement.flow.ts
    full-statement.flow.ts
    withdrawal.flow.ts
    chequebook.flow.ts
    dd.flow.ts
    stop-cheque.flow.ts
    fd-enquiry.flow.ts
    loan-summary.flow.ts
```

### 4.2 ConversationSession

```typescript
export interface ConversationSession {
  mobile: string
  customerId?: string
  jwtToken?: string
  accounts?: Account[]
  activeAccountId?: string
  flowId: FlowId
  flowState: string
  flowData: Record<string, unknown>
  pendingFlowId?: FlowId   // flow to resume after auth completes
}

type FlowId =
  | 'idle' | 'auth'
  | 'balance' | 'mini_statement' | 'full_statement'
  | 'withdrawal' | 'chequebook' | 'dd' | 'stop_cheque'
  | 'fd_enquiry' | 'loan_summary'
```

Redis key: `conv:{mobile}` (E.164 without `+`). TTL: 1800 seconds (30 min), refreshed on every inbound message.

### 4.3 Flow interface

```typescript
export interface Flow {
  id: FlowId
  step(session: ConversationSession, msg: NormalizedMessage): Promise<FlowResult>
}

export interface FlowResult {
  session: ConversationSession   // updated session to persist
  outbound: OutboundMessage      // message to send back
}
```

### 4.4 Auth gate

Any flow can declare it requires auth. If `session.jwtToken` is absent or the JWT is expired:

```
session.pendingFlowId = requestedFlowId
session.flowId = 'auth'
session.flowState = 'await_otp'
→ call existing auth.service.ts otpService.generate(mobile)
→ send "Your OTP has been sent to your registered mobile number. Please enter it now."
```

On successful OTP verify in `auth.flow.ts`:
- Call existing `auth.router` OTP verify logic (reuse `otpService.verify` + `authService.issueToken`)
- Restore `session.flowId = session.pendingFlowId`
- Clear `pendingFlowId`
- Continue into the restored flow

### 4.5 Main menu

Sent on: first message ("Hi" or any unrecognised input in idle state), or customer types "menu" / "0" at any point.

WhatsApp list message with one section:

```
Header: "SmartBranch Banking"
Body:   "Welcome! How can I help you today?"
Button: "View Options"

Section: Banking
  1. Account Balance
  2. Mini Statement
  3. Full Statement (PDF)
  4. Fixed Deposit Enquiry
  5. Loan Summary

Section: Service Requests
  6. Cash Withdrawal
  7. Cheque Book Request
  8. Demand Draft
  9. Stop Cheque
```

### 4.6 Flow state tables

**balance.flow.ts**

| State | Trigger | Action | Next state |
|---|---|---|---|
| `start` | flow entered | if multi-account → ask account selection (list); else → fetch balance | `await_account` / done |
| `await_account` | list_reply | set activeAccountId | fetch balance → done |
| done | — | send balance text, reset to idle | — |

**mini_statement.flow.ts** — same pattern as balance; shows last 5 transactions as formatted text.

**full_statement.flow.ts**

| State | Trigger | Action | Next state |
|---|---|---|---|
| `start` | flow entered | account selection if needed | `await_account` / `await_from` |
| `await_account` | list_reply | set activeAccountId | `await_from` |
| `await_from` | text | parse date (DD/MM/YYYY) → store in flowData | `await_to` |
| `await_to` | text | parse date → validate range (max 90 days) → generate PDF → send document | done |

**withdrawal.flow.ts**

| State | Trigger | Action | Next state |
|---|---|---|---|
| `start` | — | account selection if needed | `await_account` / `await_amount` |
| `await_account` | list_reply | — | `await_amount` |
| `await_amount` | text | parse number → store | `await_branch` |
| `await_branch` | text | store branch name | `await_slot` |
| `await_slot` | text | store preferred date/time | `await_confirm` |
| `await_confirm` | button_reply YES | create service_request → send ref number | done |
| `await_confirm` | button_reply NO | cancel → main menu | done |

**chequebook.flow.ts**

| State | Trigger | Action | Next state |
|---|---|---|---|
| `start` | — | ask type: Savings / Current (buttons) | `await_type` |
| `await_type` | button_reply | store type | `await_leaves` |
| `await_leaves` | button_reply | 25 / 50 / 100 leaves (buttons) | `await_delivery` |
| `await_delivery` | button_reply | Branch pickup / Post (buttons) | `await_confirm` |
| `await_confirm` | button_reply YES | create service_request → ref number | done |
| `await_confirm` | button_reply NO | cancel | done |

**dd.flow.ts**

| State | Trigger | Action | Next state |
|---|---|---|---|
| `start` | — | ask amount | `await_amount` |
| `await_amount` | text | parse number → store | `await_payee` |
| `await_payee` | text | store payee name | `await_branch` |
| `await_branch` | text | store branch | `await_confirm` |
| `await_confirm` | button_reply YES | create service_request → ref number | done |
| `await_confirm` | button_reply NO | cancel | done |

**stop_cheque.flow.ts**

| State | Trigger | Action | Next state |
|---|---|---|---|
| `start` | — | ask cheque number | `await_cheque_num` |
| `await_cheque_num` | text | store cheque number | `await_reason` |
| `await_reason` | button_reply | Lost / Stolen / Payment stopped (buttons) | `await_confirm` |
| `await_confirm` | button_reply YES | create service_request → ref number | done |
| `await_confirm` | button_reply NO | cancel | done |

**fd_enquiry.flow.ts** — account selection → `getFDSummary()` → formatted text list of FDs.

**loan_summary.flow.ts** — account selection → `getLoanSummary()` → formatted text (outstanding balance, EMI, next due date).

---

## 5. Banking Operations Expansion

### 5.1 New CBSAdapter methods

```typescript
// Added to CBSAdapter interface
getFDSummary(accountId: string): Promise<FDSummary[]>
getLoanSummary(accountId: string): Promise<LoanSummary>

export interface FDSummary {
  fdNumber: string
  principalAmount: number
  interestRate: number
  maturityDate: string   // ISO date string
  maturityAmount: number
  currency: string
}

export interface LoanSummary {
  loanNumber: string
  outstandingBalance: number
  emiAmount: number
  nextDueDate: string    // ISO date string
  currency: string
}
```

MockAdapter stub data:
- ACC001 → 1 FD (₹2,00,000, 7.5%, matures 2027-06-18)
- ACC001 → 1 loan (₹5,00,000 outstanding, EMI ₹12,500, due 2026-07-05)

FlexcubeAdapter: DB-mode queries (`queries/getFD.sql`, `queries/getLoan.sql`) for reads.

### 5.2 New REST endpoints

All require Bearer JWT (existing `authMiddleware`).

```
GET  /api/v1/accounts/:id/fd          → FDSummary[]
GET  /api/v1/accounts/:id/loan        → LoanSummary

POST /api/v1/requests/withdrawal      → { referenceNumber, requestId }
POST /api/v1/requests/chequebook      → { referenceNumber, requestId }
POST /api/v1/requests/dd              → { referenceNumber, requestId }
POST /api/v1/requests/stop-cheque     → { referenceNumber, requestId }

GET  /api/v1/requests/:id             → ServiceRequest (status check)
```

Ownership check on `accountId` before any CBS call (same pattern as Phase 1 banking routes).

### 5.3 Service Requests module

```
apps/api/src/modules/requests/
  requests.router.ts
  requests.service.ts    ← createRequest(), getRequest(), generateRefNumber()
```

**Reference number:** `SB-YYYYMMDD-XXXXX`
- Daily counter stored in Redis key `ref_seq:YYYYMMDD` with TTL = 48 h
- Incremented with `INCR` (atomic) → zero-padded to 5 digits
- Example: `SB-20260618-00001`

**createRequest() validates:**
- `accountId` owned by `customerId` (from JWT)
- `operationType` is a known type
- Required fields present for the operation type

**Audit logging:** every `createRequest()` logs to `audit_log` with `module='requests'`, `operation=operationType`, `resource_id=referenceNumber`, `status='success'`.

### 5.4 Flyway migration

`apps/api/src/db/migrations/V4__create_service_requests.sql`:

```sql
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
```

---

## 6. PDF Statement Generation

Library: `pdfmake` — pure Node.js, no headless browser, no extra container.

### 6.1 PdfService

```
apps/api/src/modules/banking/pdf.service.ts
```

```typescript
export function generateStatementPdf(
  account: Account,
  transactions: Transaction[],
  from: string,
  to: string,
  bankName: string
): Buffer
```

**PDF layout:**
- Header: bank name (from `BANK_NAME` env var), "Account Statement" title
- Account section: account number (masked: `****XXXX`), account holder name, account type
- Date range: "From DD/MM/YYYY to DD/MM/YYYY"
- Transaction table: Date | Description | Debit | Credit | Balance
- Footer: "Generated on {timestamp} by SmartBranch. This is a system-generated document."

New env var: `BANK_NAME=` (required; used in PDF header and WhatsApp messages).

### 6.2 Delivery via WhatsApp

In `full-statement.flow.ts`, after PDF generation:

```typescript
const buffer = generateStatementPdf(account, transactions, from, to, config.bankName)
await whatsAppAdapter.sendDocument(session.mobile, buffer, `statement-${from}-${to}.pdf`, 'Your account statement')
```

### 6.3 Delivery via REST API

Existing `GET /api/v1/accounts/:id/statement` gains optional `?format=pdf` query param:
- Without param: returns JSON (existing behaviour)
- With `?format=pdf`: returns `Content-Type: application/pdf` binary response

---

## 7. Testing

### 7.1 Unit tests

```
tests/api/
  whatsapp/
    meta-cloud-adapter.test.ts    ← normalize(), HMAC verify
  conversation/
    conversation-engine.test.ts   ← session load/save, auth gate, flow dispatch
    flows/
      balance.flow.test.ts
      full-statement.flow.test.ts
      withdrawal.flow.test.ts
      stop-cheque.flow.test.ts
  requests/
    requests.service.test.ts      ← createRequest(), generateRefNumber()
  banking/
    pdf.service.test.ts           ← generateStatementPdf() returns Buffer, contains expected text
```

### 7.2 Test coverage targets

- `meta-cloud-adapter.test.ts`: valid payload normalizes correctly; invalid HMAC returns false; unknown message type returns null
- `conversation-engine.test.ts`: idle → main menu; unauthed flow → auth gate; auth flow → OTP → restore pending flow; session TTL refreshed
- Each flow: happy path (all states traversed, service_request created or CBS called); cancellation path; invalid input handled gracefully
- `requests.service.test.ts`: ref number format; uniqueness (INCR mock); unknown operation type rejects; account not owned rejects
- `pdf.service.test.ts`: output is a non-empty Buffer; contains account number (masked) and transaction count

### 7.3 Mock patterns

- Redis: use `ioredis-mock` (already a devDependency pattern from Phase 1)
- WhatsAppAdapter: Jest mock — spy on `sendText`, `sendButtons`, `sendList`, `sendDocument`
- CBS adapter: use existing MockAdapter

---

## 8. Security

- **HMAC verification** on every inbound WhatsApp webhook — raw body preserved via `express.raw()` on this route
- **No OTP in logs** — same rule as Phase 1; only `{ mobile }` logged
- **Account ownership** checked before every CBS call and before creating service requests
- **JWT expiry** checked before every authenticated flow step; expired → re-auth gate
- **PDF buffer** never written to disk — generated in-memory and sent directly
- **WHATSAPP_ACCESS_TOKEN** treated as a secret (same startup-required pattern as JWT_SECRET)
- **Rate limiting** — existing global 100/15min and OTP 5/min apply to `/webhook/whatsapp` route

---

## 9. File Change Summary

### New files

```
apps/api/src/modules/whatsapp/
  whatsapp.router.ts
  whatsapp.service.ts
  adapters/WhatsAppAdapter.ts
  adapters/MetaCloudAdapter.ts
  types.ts

apps/api/src/modules/conversation/
  conversation.engine.ts
  flow.router.ts
  session.service.ts
  message.builder.ts
  flows/idle.flow.ts
  flows/auth.flow.ts
  flows/balance.flow.ts
  flows/mini-statement.flow.ts
  flows/full-statement.flow.ts
  flows/withdrawal.flow.ts
  flows/chequebook.flow.ts
  flows/dd.flow.ts
  flows/stop-cheque.flow.ts
  flows/fd-enquiry.flow.ts
  flows/loan-summary.flow.ts

apps/api/src/modules/requests/
  requests.router.ts
  requests.service.ts

apps/api/src/db/migrations/
  V4__create_service_requests.sql

tests/api/whatsapp/
  meta-cloud-adapter.test.ts
tests/api/conversation/
  conversation-engine.test.ts
  flows/balance.flow.test.ts
  flows/full-statement.flow.test.ts
  flows/withdrawal.flow.test.ts
  flows/stop-cheque.flow.test.ts
tests/api/requests/
  requests.service.test.ts
tests/api/banking/
  pdf.service.test.ts
```

### Modified files

```
apps/api/src/app.ts                              ← register whatsapp + requests routers
apps/api/src/config/index.ts                     ← WHATSAPP_* + BANK_NAME env vars
apps/api/src/adapters/cbs/CBSAdapter.ts          ← + getFDSummary, getLoanSummary
apps/api/src/adapters/cbs/mock/MockAdapter.ts    ← stub FD + loan data
apps/api/src/adapters/cbs/flexcube/
  FlexcubeAdapter.ts                             ← + getFDSummary, getLoanSummary
  queries/getFD.sql                              ← new
  queries/getLoan.sql                            ← new
apps/api/src/modules/banking/banking.router.ts   ← + FD + loan endpoints + ?format=pdf
apps/api/src/modules/banking/banking.service.ts  ← + getFDSummary, getLoanSummary
apps/api/src/modules/banking/pdf.service.ts      ← new in banking module
apps/api/package.json                            ← + pdfmake
.env.example                                     ← + WHATSAPP_* + BANK_NAME
```

---

## 10. Phased Delivery Context

This spec covers Phase 2 only. It does not include:
- BSP adapters (Phase 6)
- KYC/onboarding flows (Phase 3)
- Back-office approval queue UI for service_requests (Phase 5)
- Workflow Engine STP routing (Phase 5) — all service requests land as `status='pending'` for manual back-office action
