# SmartBranch Phase 2 — WhatsApp Channel + Banking Operations Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver the WhatsApp customer channel and the full set of banking operations (balance, statements with PDF, FD/loan enquiry, and all service requests) on top of the Phase 1 foundation, fully button/menu-driven with no branch visit required.

**Architecture:** A new WhatsApp channel layer (Meta Cloud API webhook with HMAC verification) feeds a Redis-backed conversation FSM engine. Each banking capability is a self-contained flow. Banking operations reuse the existing CBS Adapter singleton and `bankingService`; service requests persist to a new `service_requests` table with Redis-generated reference numbers. PDFs are generated in-memory with pdfmake (standard fonts, no headless browser).

**Tech Stack:** Node.js 20 LTS, TypeScript 5 (strict), Express 4, PostgreSQL 16, Redis 7 (node-redis), pdfmake 0.2, Node 20 global `fetch`/`FormData`/`Blob` for Meta calls, jest + supertest.

## Global Constraints

- Node.js >= 20 LTS; TypeScript strict mode on all packages
- All REST API routes prefixed `/api/v1/`; the WhatsApp webhook is mounted at `/webhook/whatsapp` (no prefix — Meta needs a stable URL)
- HMAC-SHA256 verification (`X-Hub-Signature-256`) on every inbound webhook POST against the raw body, using `WHATSAPP_WEBHOOK_SECRET`; failures return `401` before any processing
- The webhook route receives the raw body via `express.raw({ type: '*/*' })` mounted on `/webhook/whatsapp` **before** the global `express.json()`
- OTP rules unchanged from Phase 1: 6 digits, 5-min TTL, max 3 attempts → 15-min lockout (reuse `otpService`)
- JWT: 30-min expiry, HS256 (reuse `authService`); expired token → re-auth gate
- Conversation session: Redis key `conv:{mobile}` (E.164 without `+`), TTL 1800s, refreshed on every inbound message
- Reference number format: `SB-YYYYMMDD-XXXXX`, daily Redis counter `ref_seq:YYYYMMDD` (INCR, TTL 48h), zero-padded to 5 digits
- Account ownership checked before every CBS call and before creating any service request (reuse the `bankingService` ownership pattern)
- PII in logs masked (account → `****1234`); **no OTP in logs**
- PDF buffers are generated in-memory and never written to disk
- `service_requests` rows are created with `status='pending'` (back-office approval is Phase 5)
- All four `WHATSAPP_*` vars and `BANK_NAME` are required at startup (same fail-fast pattern as `JWT_SECRET`)
- All tests use the Mock CBS adapter; Redis and the PG pool are mocked via `jest.mock` (node-redis pattern from Phase 1 `tests/api/auth.test.ts`) — **not** `ioredis-mock`

---

## File Structure

```
apps/api/src/
├── config/index.ts                         ← MODIFY: + whatsapp.*, bankName
├── app.ts                                   ← MODIFY: raw-body webhook, register whatsapp + requests routers
├── shared/types.ts                          ← (unchanged; Account/Transaction reused)
├── adapters/cbs/
│   ├── CBSAdapter.ts                        ← MODIFY: + FDSummary, LoanSummary, getFDSummary, getLoanSummary
│   ├── mock/MockAdapter.ts                  ← MODIFY: + FD/loan stub data + methods
│   └── flexcube/
│       ├── FlexcubeAdapter.ts               ← MODIFY: + getFDSummary, getLoanSummary
│       ├── FlexcubeDBReader.ts              ← MODIFY: + getFDSummary, getLoanSummary
│       └── queries/{getFD.sql,getLoan.sql}  ← NEW
├── db/migrations/V4__create_service_requests.sql   ← NEW
├── modules/
│   ├── banking/
│   │   ├── banking.service.ts               ← MODIFY: + getFDSummary, getLoanSummary
│   │   ├── banking.router.ts                ← MODIFY: + /fd, /loan, ?format=pdf
│   │   └── pdf.service.ts                   ← NEW
│   ├── requests/
│   │   ├── requests.service.ts              ← NEW
│   │   └── requests.router.ts               ← NEW
│   ├── whatsapp/
│   │   ├── types.ts                         ← NEW: NormalizedMessage, OutboundMessage, Button, ListSection
│   │   ├── adapters/WhatsAppAdapter.ts      ← NEW: interface
│   │   ├── adapters/MetaCloudAdapter.ts     ← NEW: Meta Cloud API impl (global fetch)
│   │   ├── whatsapp.service.ts              ← NEW: HMAC verify + outbound dispatch
│   │   └── whatsapp.router.ts               ← NEW: GET (challenge) + POST (inbound)
│   └── conversation/
│       ├── types.ts                         ← NEW: FlowId, ConversationSession
│       ├── flow.ts                          ← NEW: Flow, FlowResult interfaces
│       ├── session.service.ts               ← NEW: Redis get/save/clear
│       ├── message.builder.ts               ← NEW: build* helpers + main menu + account list
│       ├── flow.router.ts                   ← NEW: FlowId → Flow registry
│       ├── conversation.engine.ts           ← NEW: handle(msg)
│       └── flows/
│           ├── idle.flow.ts
│           ├── auth.flow.ts
│           ├── balance.flow.ts
│           ├── mini-statement.flow.ts
│           ├── full-statement.flow.ts
│           ├── withdrawal.flow.ts
│           ├── chequebook.flow.ts
│           ├── dd.flow.ts
│           ├── stop-cheque.flow.ts
│           ├── fd-enquiry.flow.ts
│           └── loan-summary.flow.ts
tests/api/
├── banking/pdf.service.test.ts              ← NEW
├── requests/requests.service.test.ts        ← NEW
├── whatsapp/meta-cloud-adapter.test.ts      ← NEW
└── conversation/
    ├── conversation-engine.test.ts          ← NEW
    └── flows/{balance,full-statement,withdrawal,stop-cheque}.flow.test.ts  ← NEW
apps/api/jest.config.ts                       ← MODIFY: + WHATSAPP_* + BANK_NAME test env defaults
.env.example                                  ← MODIFY: + WHATSAPP_* + BANK_NAME
apps/api/package.json                         ← MODIFY: + pdfmake, @types/pdfmake
```

**Spec deviations (intentional, noted for the implementer):**
1. `generateStatementPdf` returns `Promise<Buffer>` (async), not a sync `Buffer` — pdfmake's PdfPrinter streams output. Spec §6.1 showed a sync signature; the streaming version is the correct working implementation.
2. `WhatsAppAdapter.sendList` takes `(to, header, body, button, sections)` — the spec §3.4 omitted `body`/`button`, but the Meta list message API requires both.
3. Redis is mocked with `jest.mock('redis', ...)` (node-redis), not `ioredis-mock` — the codebase uses node-redis. Spec §7.3 named the wrong library.
4. MetaCloudAdapter uses Node 20 global `fetch`/`FormData`/`Blob` instead of axios — avoids a multipart-upload dependency for `sendDocument`.

---

## Task 1: CBS Adapter — FD & Loan Summary

**Files:**
- Modify: `apps/api/src/adapters/cbs/CBSAdapter.ts`
- Modify: `apps/api/src/adapters/cbs/mock/MockAdapter.ts`
- Modify: `apps/api/src/adapters/cbs/flexcube/FlexcubeDBReader.ts`
- Modify: `apps/api/src/adapters/cbs/flexcube/FlexcubeAdapter.ts`
- Create: `apps/api/src/adapters/cbs/flexcube/queries/getFD.sql`
- Create: `apps/api/src/adapters/cbs/flexcube/queries/getLoan.sql`
- Modify: `tests/api/adapters/mock.adapter.test.ts`

**Interfaces:**
- Consumes: existing `CBSAdapter`, `Account` from `shared/types`.
- Produces:
  - `FDSummary { fdNumber: string; principalAmount: number; interestRate: number; maturityDate: string; maturityAmount: number; currency: string }`
  - `LoanSummary { loanNumber: string; outstandingBalance: number; emiAmount: number; nextDueDate: string; currency: string }`
  - `CBSAdapter.getFDSummary(accountId: string): Promise<FDSummary[]>`
  - `CBSAdapter.getLoanSummary(accountId: string): Promise<LoanSummary>` (throws if no loan)

- [ ] **Step 1: Add failing tests to `tests/api/adapters/mock.adapter.test.ts`**

Append inside the existing `describe('MockAdapter', ...)` block:

```typescript
  it('getFDSummary returns FDs for ACC001', async () => {
    const fds = await adapter.getFDSummary('ACC001')
    expect(fds.length).toBeGreaterThan(0)
    expect(fds[0]).toMatchObject({
      fdNumber: expect.any(String),
      principalAmount: expect.any(Number),
      interestRate: expect.any(Number),
      maturityDate: expect.any(String),
      maturityAmount: expect.any(Number),
      currency: expect.any(String),
    })
  })

  it('getFDSummary returns empty array for account with no FDs', async () => {
    const fds = await adapter.getFDSummary('ACC002')
    expect(fds).toEqual([])
  })

  it('getLoanSummary returns loan for ACC001', async () => {
    const loan = await adapter.getLoanSummary('ACC001')
    expect(loan).toMatchObject({
      loanNumber: expect.any(String),
      outstandingBalance: expect.any(Number),
      emiAmount: expect.any(Number),
      nextDueDate: expect.any(String),
      currency: expect.any(String),
    })
  })

  it('getLoanSummary throws for account with no loan', async () => {
    await expect(adapter.getLoanSummary('ACC002')).rejects.toThrow()
  })
```

- [ ] **Step 2: Run tests — verify they fail**

```bash
cd apps/api && npx jest ../../tests/api/adapters/mock.adapter.test.ts --no-coverage
```

Expected: FAIL — `adapter.getFDSummary is not a function`.

- [ ] **Step 3: Add types + methods to `CBSAdapter.ts`**

Replace the file with:

```typescript
import { Account, Transaction, StatementRequest } from '../../shared/types'

export interface BalanceResult {
  balance: number
  availableBalance: number
  currency: string
}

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

export interface CBSAdapter {
  ping(): Promise<boolean>
  getAccounts(customerId: string): Promise<Account[]>
  getBalance(accountId: string): Promise<BalanceResult>
  getStatement(req: StatementRequest): Promise<Transaction[]>
  getAccountDetails(accountId: string): Promise<Account>
  getCustomerByMobile(mobile: string): Promise<string | null>
  getFDSummary(accountId: string): Promise<FDSummary[]>
  getLoanSummary(accountId: string): Promise<LoanSummary>
}
```

- [ ] **Step 4: Implement in `MockAdapter.ts`**

Add the import for the new types and the stub data + methods. Change the first import line to:

```typescript
import { CBSAdapter, BalanceResult, FDSummary, LoanSummary } from '../CBSAdapter'
```

After the `MOBILE_TO_CUSTOMER` constant, add:

```typescript
const FDS: Record<string, FDSummary[]> = {
  ACC001: [
    {
      fdNumber: 'FD0001',
      principalAmount: 200000,
      interestRate: 7.5,
      maturityDate: '2027-06-18',
      maturityAmount: 230000,
      currency: 'INR',
    },
  ],
}

const LOANS: Record<string, LoanSummary> = {
  ACC001: {
    loanNumber: 'LN0001',
    outstandingBalance: 500000,
    emiAmount: 12500,
    nextDueDate: '2026-07-05',
    currency: 'INR',
  },
}
```

Add these two methods inside the `MockAdapter` class (before the closing brace):

```typescript
  async getFDSummary(accountId: string): Promise<FDSummary[]> {
    return FDS[accountId] ?? []
  }

  async getLoanSummary(accountId: string): Promise<LoanSummary> {
    const loan = LOANS[accountId]
    if (!loan) throw new Error(`No loan found for account ${accountId}`)
    return loan
  }
```

- [ ] **Step 5: Create `queries/getFD.sql`**

```sql
-- apps/api/src/adapters/cbs/flexcube/queries/getFD.sql
SELECT
  td.deposit_account_no  AS fd_number,
  td.principal_amount    AS principal_amount,
  td.interest_rate       AS interest_rate,
  td.maturity_date       AS maturity_date,
  td.maturity_amount     AS maturity_amount,
  td.ccy                 AS currency
FROM icvw_td_account td
WHERE td.cust_ac_no = :accountId
  AND td.record_stat = 'O'
ORDER BY td.maturity_date ASC
```

- [ ] **Step 6: Create `queries/getLoan.sql`**

```sql
-- apps/api/src/adapters/cbs/flexcube/queries/getLoan.sql
SELECT
  cl.account_number      AS loan_number,
  cl.amount_financed - cl.total_principal_paid AS outstanding_balance,
  cl.emi_amount          AS emi_amount,
  cl.next_due_date       AS next_due_date,
  cl.ccy                 AS currency
FROM cltb_account_master cl
WHERE cl.cust_ac_no = :accountId
  AND cl.record_stat = 'O'
  AND ROWNUM = 1
```

- [ ] **Step 7: Implement in `FlexcubeDBReader.ts`**

Update the type import to include the new types:

```typescript
import { Account, Transaction, StatementRequest } from '../../../shared/types'
import { BalanceResult, FDSummary, LoanSummary } from '../CBSAdapter'
```

Add the two SQL files to the `SQL` constant:

```typescript
const SQL = {
  balance: readFileSync(join(__dirname, 'queries/getBalance.sql'), 'utf8'),
  statement: readFileSync(join(__dirname, 'queries/getStatement.sql'), 'utf8'),
  fd: readFileSync(join(__dirname, 'queries/getFD.sql'), 'utf8'),
  loan: readFileSync(join(__dirname, 'queries/getLoan.sql'), 'utf8'),
}
```

Add these methods to the `FlexcubeDBReader` class:

```typescript
  async getFDSummary(accountId: string): Promise<FDSummary[]> {
    const conn = await this.getConnection()
    try {
      const result = await conn.execute(SQL.fd, { accountId }, { outFormat: oracledb.OUT_FORMAT_OBJECT })
      const rows = (result.rows as any[]) ?? []
      return rows.map(r => ({
        fdNumber: String(r.FD_NUMBER),
        principalAmount: r.PRINCIPAL_AMOUNT,
        interestRate: r.INTEREST_RATE,
        maturityDate: r.MATURITY_DATE,
        maturityAmount: r.MATURITY_AMOUNT,
        currency: r.CURRENCY,
      }))
    } finally {
      await conn.close()
    }
  }

  async getLoanSummary(accountId: string): Promise<LoanSummary> {
    const conn = await this.getConnection()
    try {
      const result = await conn.execute(SQL.loan, { accountId }, { outFormat: oracledb.OUT_FORMAT_OBJECT })
      const rows = (result.rows as any[]) ?? []
      if (!rows.length) throw Errors.accountNotFound(accountId)
      const r = rows[0]
      return {
        loanNumber: String(r.LOAN_NUMBER),
        outstandingBalance: r.OUTSTANDING_BALANCE,
        emiAmount: r.EMI_AMOUNT,
        nextDueDate: r.NEXT_DUE_DATE,
        currency: r.CURRENCY,
      }
    } finally {
      await conn.close()
    }
  }
```

- [ ] **Step 8: Implement in `FlexcubeAdapter.ts`**

Update the type import:

```typescript
import { CBSAdapter, BalanceResult, FDSummary, LoanSummary } from '../CBSAdapter'
```

Add these methods to the `FlexcubeAdapter` class:

```typescript
  async getFDSummary(accountId: string): Promise<FDSummary[]> {
    return this.db.getFDSummary(accountId)
  }

  async getLoanSummary(accountId: string): Promise<LoanSummary> {
    return this.db.getLoanSummary(accountId)
  }
```

- [ ] **Step 9: Run tests — verify they pass**

```bash
cd apps/api && npx jest ../../tests/api/adapters/mock.adapter.test.ts --no-coverage && npx tsc --noEmit
```

Expected: PASS (all mock adapter tests), and `tsc` reports no errors.

- [ ] **Step 10: Commit**

```bash
git add apps/api/src/adapters/cbs/ tests/api/adapters/mock.adapter.test.ts
git commit -m "feat: CBS adapter — FD & loan summary (interface, mock data, flexcube DB queries)"
```

---

## Task 2: PDF Statement Service

**Files:**
- Modify: `apps/api/package.json` (add `pdfmake`, `@types/pdfmake`)
- Create: `apps/api/src/modules/banking/pdf.service.ts`
- Create: `tests/api/banking/pdf.service.test.ts`

**Interfaces:**
- Consumes: `Account`, `Transaction` from `shared/types`; `maskAccount` from `shared/logger`.
- Produces: `generateStatementPdf(account: Account, transactions: Transaction[], from: string, to: string, bankName: string): Promise<Buffer>`

- [ ] **Step 1: Install pdfmake**

```bash
cd apps/api && npm install pdfmake@^0.2.10 && npm install --save-dev @types/pdfmake@^0.2.9
```

Expected: both added to `package.json`; lockfile updated.

- [ ] **Step 2: Write failing test `tests/api/banking/pdf.service.test.ts`**

```typescript
import { generateStatementPdf } from '../../../apps/api/src/modules/banking/pdf.service'
import { Account, Transaction } from '../../../apps/api/src/shared/types'

const account: Account = {
  id: 'ACC001', customerId: 'CUST001', type: 'savings', currency: 'INR',
  balance: 125000.5, availableBalance: 120000.5, status: 'active',
  productName: 'Regular Savings Account',
}

const txns: Transaction[] = [
  { id: 'T1', date: '2026-01-02', description: 'NEFT Credit', amount: 10000, type: 'credit', balance: 135000.5, reference: 'R1' },
  { id: 'T2', date: '2026-01-05', description: 'ATM Withdrawal', amount: 5000, type: 'debit', balance: 130000.5, reference: 'R2' },
]

describe('generateStatementPdf', () => {
  it('returns a non-empty Buffer starting with the PDF magic bytes', async () => {
    const buf = await generateStatementPdf(account, txns, '2026-01-01', '2026-01-31', 'Test Bank')
    expect(Buffer.isBuffer(buf)).toBe(true)
    expect(buf.length).toBeGreaterThan(0)
    expect(buf.subarray(0, 5).toString('latin1')).toBe('%PDF-')
  })

  it('produces a larger document when there are more transactions', async () => {
    const few = await generateStatementPdf(account, txns.slice(0, 1), '2026-01-01', '2026-01-31', 'Test Bank')
    const many = await generateStatementPdf(account, [...txns, ...txns, ...txns], '2026-01-01', '2026-01-31', 'Test Bank')
    expect(many.length).toBeGreaterThan(few.length)
  })
})
```

- [ ] **Step 3: Run test — verify it fails**

```bash
cd apps/api && npx jest ../../tests/api/banking/pdf.service.test.ts --no-coverage
```

Expected: FAIL — cannot find module `pdf.service`.

- [ ] **Step 4: Implement `apps/api/src/modules/banking/pdf.service.ts`**

Uses the PDF standard "Helvetica" font (built into PDF — no `.ttf` files needed).

```typescript
import PdfPrinter from 'pdfmake'
import type { TDocumentDefinitions } from 'pdfmake/interfaces'
import { Account, Transaction } from '../../shared/types'
import { maskAccount } from '../../shared/logger'

// Standard PDF-14 fonts are recognised by name — no font files required.
const printer = new PdfPrinter({
  Helvetica: {
    normal: 'Helvetica',
    bold: 'Helvetica-Bold',
    italics: 'Helvetica-Oblique',
    bolditalics: 'Helvetica-BoldOblique',
  },
})

function fmtDate(iso: string): string {
  const [y, m, d] = iso.split('-')
  return `${d}/${m}/${y}`
}

function fmtAmount(n: number): string {
  return n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

export function generateStatementPdf(
  account: Account,
  transactions: Transaction[],
  from: string,
  to: string,
  bankName: string,
): Promise<Buffer> {
  const tableBody: any[] = [
    [
      { text: 'Date', bold: true },
      { text: 'Description', bold: true },
      { text: 'Debit', bold: true, alignment: 'right' },
      { text: 'Credit', bold: true, alignment: 'right' },
      { text: 'Balance', bold: true, alignment: 'right' },
    ],
    ...transactions.map(t => [
      fmtDate(t.date),
      t.description,
      { text: t.type === 'debit' ? fmtAmount(t.amount) : '', alignment: 'right' },
      { text: t.type === 'credit' ? fmtAmount(t.amount) : '', alignment: 'right' },
      { text: fmtAmount(t.balance), alignment: 'right' },
    ]),
  ]

  const docDef: TDocumentDefinitions = {
    defaultStyle: { font: 'Helvetica', fontSize: 10 },
    content: [
      { text: bankName, fontSize: 16, bold: true },
      { text: 'Account Statement', fontSize: 13, margin: [0, 2, 0, 10] },
      { text: `Account: ${maskAccount(account.id)}` },
      { text: `Type: ${account.productName} (${account.currency})` },
      { text: `From ${fmtDate(from)} to ${fmtDate(to)}`, margin: [0, 0, 0, 10] },
      {
        table: { headerRows: 1, widths: ['auto', '*', 'auto', 'auto', 'auto'], body: tableBody },
        layout: 'lightHorizontalLines',
      },
    ],
    footer: {
      text: 'This is a system-generated document by SmartBranch.',
      italics: true,
      fontSize: 8,
      alignment: 'center',
      margin: [0, 10, 0, 0],
    },
  }

  return new Promise<Buffer>((resolve, reject) => {
    try {
      const pdfDoc = printer.createPdfKitDocument(docDef)
      const chunks: Buffer[] = []
      pdfDoc.on('data', (c: Buffer) => chunks.push(c))
      pdfDoc.on('end', () => resolve(Buffer.concat(chunks)))
      pdfDoc.on('error', reject)
      pdfDoc.end()
    } catch (err) {
      reject(err)
    }
  })
}
```

- [ ] **Step 5: Run test — verify it passes**

```bash
cd apps/api && npx jest ../../tests/api/banking/pdf.service.test.ts --no-coverage
```

Expected: PASS — 2 tests.

- [ ] **Step 6: Commit**

```bash
git add apps/api/package.json apps/api/package-lock.json apps/api/src/modules/banking/pdf.service.ts tests/api/banking/pdf.service.test.ts
git commit -m "feat: in-memory PDF statement generation (pdfmake, standard fonts)"
```

---

## Task 3: Service Requests — DB Migration + Service

**Files:**
- Create: `apps/api/src/db/migrations/V4__create_service_requests.sql`
- Create: `apps/api/src/modules/requests/requests.service.ts`
- Create: `tests/api/requests/requests.service.test.ts`

**Interfaces:**
- Consumes: `db` from `db/pool`; `createAdapter()` from CBS factory; `audit` from audit service; node-redis `createClient`.
- Produces:
  - `OperationType = 'withdrawal' | 'chequebook' | 'dd' | 'stop_cheque'`
  - `requestsService.generateRefNumber(): Promise<string>` → `SB-YYYYMMDD-XXXXX`
  - `requestsService.createRequest(input: { customerId: string; accountId: string; operationType: OperationType; data: Record<string, unknown>; channel: 'whatsapp' | 'api' | 'tablet' }): Promise<{ referenceNumber: string; requestId: string }>`
  - `requestsService.getRequest(customerId: string, requestId: string): Promise<ServiceRequest>` where `ServiceRequest = { id, referenceNumber, customerId, accountId, operationType, status, requestData, channel, createdAt }`

- [ ] **Step 1: Create migration `V4__create_service_requests.sql`**

```sql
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
```

- [ ] **Step 2: Write failing test `tests/api/requests/requests.service.test.ts`**

```typescript
// Mock node-redis (INCR-backed ref counter) and the PG pool before importing the service.
jest.mock('redis', () => {
  const store: Record<string, number> = {}
  const client = {
    connect: jest.fn().mockResolvedValue(undefined),
    incr: jest.fn(async (key: string) => { store[key] = (store[key] ?? 0) + 1; return store[key] }),
    expire: jest.fn().mockResolvedValue(1),
  }
  return { createClient: jest.fn(() => client), __client: client }
})

const inserted: any[] = []
jest.mock('../../../apps/api/src/db/pool', () => ({
  db: {
    query: jest.fn(async (sql: string, params: any[]) => {
      if (/INSERT INTO service_requests/i.test(sql)) {
        inserted.push(params)
        return { rows: [{ id: '11111111-1111-1111-1111-111111111111' }] }
      }
      if (/SELECT .* FROM service_requests/i.test(sql)) {
        return {
          rows: [{
            id: '11111111-1111-1111-1111-111111111111',
            reference_number: 'SB-20260619-00001',
            customer_id: 'CUST001', account_id: 'ACC001',
            operation_type: 'withdrawal', status: 'pending',
            request_data: { amount: 5000 }, channel: 'whatsapp',
            created_at: '2026-06-19T00:00:00Z',
          }],
        }
      }
      return { rows: [] }
    }),
  },
}))

import { requestsService } from '../../../apps/api/src/modules/requests/requests.service'

describe('requestsService.generateRefNumber', () => {
  it('produces the SB-YYYYMMDD-XXXXX format with zero-padded counter', async () => {
    const ref = await requestsService.generateRefNumber()
    expect(ref).toMatch(/^SB-\d{8}-\d{5}$/)
  })

  it('increments the counter across calls', async () => {
    const a = await requestsService.generateRefNumber()
    const b = await requestsService.generateRefNumber()
    expect(a).not.toEqual(b)
  })
})

describe('requestsService.createRequest', () => {
  it('creates a request for an owned account and returns a reference number', async () => {
    const res = await requestsService.createRequest({
      customerId: 'CUST001', accountId: 'ACC001',
      operationType: 'withdrawal', data: { amount: 5000 }, channel: 'whatsapp',
    })
    expect(res.referenceNumber).toMatch(/^SB-\d{8}-\d{5}$/)
    expect(res.requestId).toBeTruthy()
  })

  it('rejects when the account is not owned by the customer', async () => {
    await expect(requestsService.createRequest({
      customerId: 'CUST001', accountId: 'NOT_OWNED',
      operationType: 'withdrawal', data: {}, channel: 'whatsapp',
    })).rejects.toThrow()
  })

  it('rejects an unknown operation type', async () => {
    await expect(requestsService.createRequest({
      customerId: 'CUST001', accountId: 'ACC001',
      operationType: 'teleport' as any, data: {}, channel: 'whatsapp',
    })).rejects.toThrow()
  })
})
```

- [ ] **Step 2b: Run test — verify it fails**

```bash
cd apps/api && npx jest ../../tests/api/requests/requests.service.test.ts --no-coverage
```

Expected: FAIL — cannot find module `requests.service`.

- [ ] **Step 3: Implement `apps/api/src/modules/requests/requests.service.ts`**

```typescript
import { createClient } from 'redis'
import { config } from '../../config'
import { db } from '../../db/pool'
import { createAdapter } from '../../adapters/cbs/adapter.factory'
import { audit } from '../audit/audit.service'
import { Errors, AppError } from '../../shared/errors'
import { logger } from '../../shared/logger'

export type OperationType = 'withdrawal' | 'chequebook' | 'dd' | 'stop_cheque'
const KNOWN_TYPES: OperationType[] = ['withdrawal', 'chequebook', 'dd', 'stop_cheque']

export interface ServiceRequest {
  id: string
  referenceNumber: string
  customerId: string
  accountId: string
  operationType: string
  status: string
  requestData: Record<string, unknown>
  channel: string
  createdAt: string
}

const REF_SEQ_TTL = 48 * 60 * 60   // 48 hours

const redis = createClient({ url: config.redis.url })
redis.connect().catch(err => logger.error('Redis connect error (requests)', { error: String(err) }))

function todayStamp(): string {
  const now = new Date()
  const y = now.getUTCFullYear()
  const m = String(now.getUTCMonth() + 1).padStart(2, '0')
  const d = String(now.getUTCDate()).padStart(2, '0')
  return `${y}${m}${d}`
}

export const requestsService = {
  async generateRefNumber(): Promise<string> {
    const stamp = todayStamp()
    const key = `ref_seq:${stamp}`
    const seq = await redis.incr(key)
    if (seq === 1) await redis.expire(key, REF_SEQ_TTL)
    return `SB-${stamp}-${String(seq).padStart(5, '0')}`
  },

  async createRequest(input: {
    customerId: string
    accountId: string
    operationType: OperationType
    data: Record<string, unknown>
    channel: 'whatsapp' | 'api' | 'tablet'
  }): Promise<{ referenceNumber: string; requestId: string }> {
    if (!KNOWN_TYPES.includes(input.operationType)) {
      throw new AppError(400, `Unknown operation type: ${input.operationType}`, 'VALIDATION_ERROR')
    }

    const accounts = await createAdapter().getAccounts(input.customerId)
    if (!accounts.some(a => a.id === input.accountId)) {
      throw Errors.accountNotFound(input.accountId)
    }

    const referenceNumber = await this.generateRefNumber()
    const result = await db.query(
      `INSERT INTO service_requests (reference_number, customer_id, account_id, operation_type, request_data, channel)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [referenceNumber, input.customerId, input.accountId, input.operationType, JSON.stringify(input.data), input.channel],
    )
    const requestId = result.rows[0].id as string

    await audit.log({
      actorType: 'customer', actorId: input.customerId, module: 'requests',
      operation: input.operationType, resourceId: referenceNumber, status: 'success',
    })

    return { referenceNumber, requestId }
  },

  async getRequest(customerId: string, requestId: string): Promise<ServiceRequest> {
    const result = await db.query(
      `SELECT id, reference_number, customer_id, account_id, operation_type, status, request_data, channel, created_at
       FROM service_requests WHERE id = $1`,
      [requestId],
    )
    const row = result.rows[0]
    if (!row || row.customer_id !== customerId) throw Errors.forbidden()
    return {
      id: row.id,
      referenceNumber: row.reference_number,
      customerId: row.customer_id,
      accountId: row.account_id,
      operationType: row.operation_type,
      status: row.status,
      requestData: row.request_data,
      channel: row.channel,
      createdAt: typeof row.created_at === 'string' ? row.created_at : new Date(row.created_at).toISOString(),
    }
  },
}
```

- [ ] **Step 4: Run test — verify it passes**

```bash
cd apps/api && npx jest ../../tests/api/requests/requests.service.test.ts --no-coverage
```

Expected: PASS — 5 tests.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/db/migrations/V4__create_service_requests.sql apps/api/src/modules/requests/requests.service.ts tests/api/requests/requests.service.test.ts
git commit -m "feat: service requests — schema, ref-number generation, createRequest with ownership + audit"
```

---

## Task 4: Banking + Requests REST Endpoints

**Files:**
- Modify: `apps/api/src/config/index.ts` (add `bankName`)
- Modify: `apps/api/src/modules/banking/banking.service.ts`
- Modify: `apps/api/src/modules/banking/banking.router.ts`
- Create: `apps/api/src/modules/requests/requests.router.ts`
- Modify: `apps/api/src/app.ts`
- Modify: `apps/api/jest.config.ts` (add `BANK_NAME` test default — `WHATSAPP_*` added in Task 5)
- Modify: `tests/api/banking.test.ts` (add FD/loan/pdf cases)

**Interfaces:**
- Consumes: `bankingService` ownership pattern, `requestsService` (Task 3), `generateStatementPdf` (Task 2).
- Produces:
  - `bankingService.getFDSummary(customerId, accountId)`, `bankingService.getLoanSummary(customerId, accountId)`
  - `GET /api/v1/accounts/:id/fd`, `GET /api/v1/accounts/:id/loan`
  - `GET /api/v1/accounts/:id/statement?format=pdf` → `application/pdf`
  - `POST /api/v1/requests/{withdrawal,chequebook,dd,stop-cheque}` → `{ referenceNumber, requestId }`
  - `GET /api/v1/requests/:id` → `ServiceRequest`

- [ ] **Step 1: Add `bankName` to `config/index.ts`**

Add after the `sms` block (before the closing `}` of the config object):

```typescript
  bankName: requireEnv('BANK_NAME'),
```

- [ ] **Step 2: Add `BANK_NAME` default to `jest.config.ts`**

Add to the env-default block at the top:

```typescript
process.env.BANK_NAME = process.env.BANK_NAME || 'Test Bank'
```

- [ ] **Step 3: Add FD/loan to `banking.service.ts`**

Add these methods to the `bankingService` object (mirror the existing ownership + audit pattern used by `getBalance`):

```typescript
  async getFDSummary(customerId: string, accountId: string) {
    const accounts = await adapter.getAccounts(customerId)
    if (!accounts.find(a => a.id === accountId)) throw Errors.accountNotFound(accountId)
    try {
      const fds = await adapter.getFDSummary(accountId)
      await audit.log({ actorType: 'customer', actorId: customerId, module: 'banking', operation: 'get_fd', resourceId: accountId, status: 'success' })
      return fds
    } catch (err) {
      if (err instanceof AppError) throw err
      throw Errors.cbsUnavailable()
    }
  },

  async getLoanSummary(customerId: string, accountId: string) {
    const accounts = await adapter.getAccounts(customerId)
    if (!accounts.find(a => a.id === accountId)) throw Errors.accountNotFound(accountId)
    try {
      const loan = await adapter.getLoanSummary(accountId)
      await audit.log({ actorType: 'customer', actorId: customerId, module: 'banking', operation: 'get_loan', resourceId: accountId, status: 'success' })
      return loan
    } catch (err) {
      if (err instanceof AppError) throw err
      throw Errors.cbsUnavailable()
    }
  },
```

If `banking.service.ts` does not already import `AppError`, change its errors import to:

```typescript
import { Errors, AppError } from '../../shared/errors'
```

- [ ] **Step 4: Add FD/loan routes + `?format=pdf` to `banking.router.ts`**

Replace the file with:

```typescript
import { Router, Request, Response, NextFunction } from 'express'
import { authMiddleware } from '../../shared/middleware/auth.middleware'
import { bankingService } from './banking.service'
import { generateStatementPdf } from './pdf.service'
import { createAdapter } from '../../adapters/cbs/adapter.factory'
import { config } from '../../config'
import { AppError } from '../../shared/errors'

export const bankingRouter = Router()
bankingRouter.use(authMiddleware)

bankingRouter.get('/accounts', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const customerId = (req as any).customerId
    res.json(await bankingService.getAccounts(customerId))
  } catch (err) { next(err) }
})

bankingRouter.get('/accounts/:id/balance', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const customerId = (req as any).customerId
    res.json(await bankingService.getBalance(customerId, req.params.id))
  } catch (err) { next(err) }
})

bankingRouter.get('/accounts/:id/statement', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { from, to, format } = req.query
    if (typeof from !== 'string' || typeof to !== 'string') throw new AppError(400, 'from and to date params required', 'VALIDATION_ERROR')
    const customerId = (req as any).customerId
    const txns = await bankingService.getStatement(customerId, { accountId: req.params.id, from, to })
    if (format === 'pdf') {
      const account = await createAdapter().getAccountDetails(req.params.id)
      const pdf = await generateStatementPdf(account, txns, from, to, config.bankName)
      res.setHeader('Content-Type', 'application/pdf')
      res.setHeader('Content-Disposition', `attachment; filename="statement-${from}-${to}.pdf"`)
      res.send(pdf)
      return
    }
    res.json(txns)
  } catch (err) { next(err) }
})

bankingRouter.get('/accounts/:id/fd', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const customerId = (req as any).customerId
    res.json(await bankingService.getFDSummary(customerId, req.params.id))
  } catch (err) { next(err) }
})

bankingRouter.get('/accounts/:id/loan', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const customerId = (req as any).customerId
    res.json(await bankingService.getLoanSummary(customerId, req.params.id))
  } catch (err) { next(err) }
})
```

- [ ] **Step 5: Create `requests.router.ts`**

```typescript
import { Router, Request, Response, NextFunction } from 'express'
import { authMiddleware } from '../../shared/middleware/auth.middleware'
import { requestsService, OperationType } from './requests.service'
import { AppError } from '../../shared/errors'

export const requestsRouter = Router()
requestsRouter.use(authMiddleware)

function makeHandler(operationType: OperationType, requiredFields: string[]) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const customerId = (req as any).customerId
      const { accountId, ...data } = req.body ?? {}
      if (!accountId || typeof accountId !== 'string') throw new AppError(400, 'accountId is required', 'VALIDATION_ERROR')
      for (const f of requiredFields) {
        if (data[f] === undefined || data[f] === null || data[f] === '') {
          throw new AppError(400, `${f} is required`, 'VALIDATION_ERROR')
        }
      }
      const result = await requestsService.createRequest({ customerId, accountId, operationType, data, channel: 'api' })
      res.status(201).json(result)
    } catch (err) { next(err) }
  }
}

requestsRouter.post('/withdrawal', makeHandler('withdrawal', ['amount', 'branch', 'slot']))
requestsRouter.post('/chequebook', makeHandler('chequebook', ['accountType', 'leaves', 'delivery']))
requestsRouter.post('/dd', makeHandler('dd', ['amount', 'payee', 'branch']))
requestsRouter.post('/stop-cheque', makeHandler('stop_cheque', ['chequeNumber', 'reason']))

requestsRouter.get('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const customerId = (req as any).customerId
    res.json(await requestsService.getRequest(customerId, req.params.id))
  } catch (err) { next(err) }
})
```

- [ ] **Step 6: Register `requestsRouter` in `app.ts`**

Add the import near the other router imports:

```typescript
import { requestsRouter } from './modules/requests/requests.router'
```

Add the mount after the banking router line (`app.use('/api/v1', bankingRouter)`):

```typescript
  app.use('/api/v1/requests', requestsRouter)
```

- [ ] **Step 7: Add FD/loan/pdf cases to `tests/api/banking.test.ts`**

Append these `describe` blocks (the file already builds a valid `token` and `accountId` in its existing `beforeAll`/first test):

```typescript
describe('GET /api/v1/accounts/:id/fd', () => {
  it('returns FD summaries for an owned account', async () => {
    const res = await request.get('/api/v1/accounts/ACC001/fd').set('Authorization', `Bearer ${token}`)
    expect(res.status).toBe(200)
    expect(Array.isArray(res.body)).toBe(true)
  })
})

describe('GET /api/v1/accounts/:id/loan', () => {
  it('returns the loan summary for an owned account', async () => {
    const res = await request.get('/api/v1/accounts/ACC001/loan').set('Authorization', `Bearer ${token}`)
    expect(res.status).toBe(200)
    expect(res.body).toMatchObject({ loanNumber: expect.any(String), emiAmount: expect.any(Number) })
  })
})

describe('GET /api/v1/accounts/:id/statement?format=pdf', () => {
  it('returns a PDF document', async () => {
    const res = await request
      .get('/api/v1/accounts/ACC001/statement?from=2026-01-01&to=2026-01-31&format=pdf')
      .set('Authorization', `Bearer ${token}`)
      .buffer(true)
      .parse((r, cb) => { const chunks: Buffer[] = []; r.on('data', (c: Buffer) => chunks.push(c)); r.on('end', () => cb(null, Buffer.concat(chunks))) })
    expect(res.status).toBe(200)
    expect(res.headers['content-type']).toContain('application/pdf')
    expect((res.body as Buffer).subarray(0, 5).toString('latin1')).toBe('%PDF-')
  })
})
```

- [ ] **Step 8: Run banking + full suite — verify pass**

```bash
cd apps/api && npx jest --no-coverage && npx tsc --noEmit
```

Expected: PASS — all suites; `tsc` clean. (Note: `BANK_NAME` default now set; `WHATSAPP_*` not yet referenced by config, so config still loads.)

- [ ] **Step 9: Commit**

```bash
git add apps/api/src/config/index.ts apps/api/jest.config.ts apps/api/src/modules/banking/ apps/api/src/modules/requests/requests.router.ts apps/api/src/app.ts tests/api/banking.test.ts
git commit -m "feat: REST endpoints — FD/loan, statement PDF, service request submission"
```

---

> **Tasks 5–9 are specified in the companion file** `2026-06-19-phase2-whatsapp-banking-part2.md` (WhatsApp channel, conversation engine, flows, and E2E verification). Continue there after Task 4 is green.
