# SmartBranch Phase 3 — Part 2: Tier Processor, KYC Service, Agent Module, WhatsApp Onboarding

> **For agentic workers:** Continuation of `2026-06-19-phase3-kyc-onboarding-ml.md`. Complete Tasks 1–4 there first. Same Global Constraints apply. REQUIRED SUB-SKILL: superpowers:subagent-driven-development or superpowers:executing-plans.

---

## Task 5: Tier Processor

**Files:**
- Create: `apps/api/src/modules/kyc/tier.processor.ts`
- Create: `tests/api/kyc/tier-processor.test.ts`

**Interfaces:**
- Consumes: `MLClient` (Task 2), `CBSAdapter.openAccount` (Task 3), `documentsService` (Task 4), `Application`/`KycDocument` (Task 4), `config.kyc.thresholds`.
- Produces:
  - `TierResult = { status: 'approved' | 'under_review'; cbsAccountNumber?: string; mlSummary: Record<string, unknown> }`
  - `tierProcessor.process(application: Application, deps: { ml: MLClient; adapter: CBSAdapter }): Promise<TierResult>`

- [ ] **Step 1: Write failing test `tests/api/kyc/tier-processor.test.ts`**

```typescript
// documentsService is the source of decrypted bytes; mock it.
jest.mock('../../../apps/api/src/modules/kyc/documents.service', () => ({
  documentsService: {
    listForApplication: jest.fn(async () => ([
      { id: 'id-doc', applicationId: 'app-1', docType: 'passport', mimeType: 'image/png', ocrResult: null, confidence: null, verifyStatus: 'pending' },
      { id: 'selfie-doc', applicationId: 'app-1', docType: 'selfie', mimeType: 'image/png', ocrResult: null, confidence: null, verifyStatus: 'pending' },
    ])),
    fetch: jest.fn(async (docId: string) => ({ bytes: Buffer.from(docId), mimeType: 'image/png', docType: docId === 'selfie-doc' ? 'selfie' : 'passport' })),
  },
}))

import { tierProcessor } from '../../../apps/api/src/modules/kyc/tier.processor'
import { FakeMLClient } from '../../../apps/api/src/adapters/ml/MLClient'
import { Application } from '../../../apps/api/src/modules/kyc/kyc.types'

function app(tier: 1 | 2): Application {
  return {
    id: 'app-1', applicantMobile: '919999999999', customerId: null, productType: tier === 2 ? 'savings' : 'current',
    status: 'submitted', kycTier: tier, personalDetails: { name: 'A' }, assignedAgentId: null,
    cbsAccountNumber: null, mlSummary: null, rejectionReason: null, channel: 'api', createdAt: '2026-06-19T00:00:00Z',
  }
}

const adapter = { openAccount: jest.fn(async () => ({ accountNumber: 'ACC2001' })) } as any

beforeEach(() => jest.clearAllMocks())

describe('tierProcessor.process', () => {
  it('Tier 1 routes to under_review without auto-approval', async () => {
    const res = await tierProcessor.process(app(1), { ml: new FakeMLClient(), adapter })
    expect(res.status).toBe('under_review')
    expect(adapter.openAccount).not.toHaveBeenCalled()
  })

  it('Tier 2 auto-approves when all checks pass and calls openAccount', async () => {
    const res = await tierProcessor.process(app(2), { ml: new FakeMLClient({ confidence: 95 }), adapter })
    expect(res.status).toBe('approved')
    expect(res.cbsAccountNumber).toBe('ACC2001')
    expect(adapter.openAccount).toHaveBeenCalledTimes(1)
  })

  it('Tier 2 escalates on low confidence', async () => {
    const res = await tierProcessor.process(app(2), { ml: new FakeMLClient({ confidence: 40 }), adapter })
    expect(res.status).toBe('under_review')
    expect(adapter.openAccount).not.toHaveBeenCalled()
  })

  it('Tier 2 escalates on face mismatch even with high confidence', async () => {
    const res = await tierProcessor.process(app(2), { ml: new FakeMLClient({ confidence: 95, match: false }), adapter })
    expect(res.status).toBe('under_review')
  })

  it('Tier 2 escalates on duplicate fraud signal', async () => {
    const res = await tierProcessor.process(app(2), { ml: new FakeMLClient({ confidence: 95, duplicate: true }), adapter })
    expect(res.status).toBe('under_review')
  })
})
```

- [ ] **Step 2: Run — verify fail**

```bash
cd apps/api && npx jest --testPathPattern="tier-processor" --no-coverage
```

Expected: FAIL — cannot find `tier.processor`.

- [ ] **Step 3: Create `tier.processor.ts`**

```typescript
import { config } from '../../config'
import { MLClient } from '../../adapters/ml/MLClient'
import { CBSAdapter } from '../../adapters/cbs/CBSAdapter'
import { documentsService } from './documents.service'
import { Application } from './kyc.types'

export interface TierResult {
  status: 'approved' | 'under_review'
  cbsAccountNumber?: string
  mlSummary: Record<string, unknown>
}

export const tierProcessor = {
  async process(application: Application, deps: { ml: MLClient; adapter: CBSAdapter }): Promise<TierResult> {
    if (application.kycTier === 1) {
      return { status: 'under_review', mlSummary: { tier: 1, note: 'manual review required' } }
    }

    // Tier 2: load the ID document + selfie, run the ML checks.
    const docs = await documentsService.listForApplication(application.id)
    const selfieMeta = docs.find(d => d.docType === 'selfie')
    const idMeta = docs.find(d => d.docType !== 'selfie')
    if (!selfieMeta || !idMeta) {
      return { status: 'under_review', mlSummary: { tier: 2, note: 'missing ID document or selfie' } }
    }
    const idBytes = (await documentsService.fetch(idMeta.id))!.bytes
    const selfieBytes = (await documentsService.fetch(selfieMeta.id))!.bytes

    const [classify, ocr, faceMatch, liveness, fraud] = await Promise.all([
      deps.ml.classify(idBytes),
      deps.ml.ocr(idBytes),
      deps.ml.faceMatch(selfieBytes, idBytes),
      deps.ml.liveness(selfieBytes),
      deps.ml.fraudCheck([idBytes, selfieBytes]),
    ])

    const t = config.kyc.thresholds
    const pass =
      ocr.confidence >= t.ocrMin &&
      faceMatch.match && faceMatch.confidence >= t.faceMatchMin &&
      liveness.live && liveness.confidence >= t.livenessMin &&
      !fraud.duplicate

    const mlSummary: Record<string, unknown> = { tier: 2, classify, ocr, faceMatch, liveness, fraud, pass }

    if (!pass) return { status: 'under_review', mlSummary }

    const { accountNumber } = await deps.adapter.openAccount({
      applicantMobile: application.applicantMobile,
      productType: application.productType,
      personalDetails: application.personalDetails,
    })
    return { status: 'approved', cbsAccountNumber: accountNumber, mlSummary }
  },
}
```

- [ ] **Step 4: Run test + tsc — verify pass**

```bash
cd apps/api && npx jest --testPathPattern="tier-processor" --no-coverage && npx tsc --noEmit
```

Expected: PASS — 5 tests; tsc clean.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/modules/kyc/tier.processor.ts tests/api/kyc/tier-processor.test.ts
git commit -m "feat: KYC tier processor — Tier 1 queue, Tier 2 ML auto-approve/escalate"
```

---

## Task 6: KYC Service + Onboarding REST API

**Files:**
- Create: `apps/api/src/modules/kyc/kyc.service.ts`
- Create: `apps/api/src/modules/kyc/onboarding.auth.ts`
- Create: `apps/api/src/modules/kyc/kyc.router.ts`
- Modify: `apps/api/src/app.ts` (register onboarding router)
- Create: `tests/api/kyc/kyc-router.test.ts`

**Interfaces:**
- Consumes: `db`, `otpService`, `tierProcessor`, `documentsService`, `httpMLClient`, `createAdapter`, `audit`, `config.kyc.productTiers`.
- Produces (used by Task 7 agent module + Task 8 flow):
  - `kycService.createApplication({applicantMobile, productType, channel}): Promise<{ applicationId: string; kycTier: 1|2 }>`
  - `kycService.getApplicantMobile(applicationId): Promise<string | null>`
  - `kycService.updateDetails(applicationId, personalDetails): Promise<void>`
  - `kycService.addDocument(applicationId, docType, mimeType, bytes): Promise<{ docId: string }>`
  - `kycService.submit(applicationId, deps?): Promise<{ status; cbsAccountNumber?: string }>`
  - `kycService.getStatus(applicationId): Promise<{ status; cbsAccountNumber: string|null; rejectionReason: string|null } | null>`
  - `kycService.getApplication(applicationId): Promise<Application | null>`
  - `kycService.listQueue(): Promise<Application[]>`
  - `kycService.approve(applicationId, agentId, deps?): Promise<{ cbsAccountNumber: string }>`
  - `kycService.reject(applicationId, agentId, reason): Promise<void>`
  - `issueOnboardingToken(applicationId): string`, `onboardingMiddleware`

- [ ] **Step 1: Create `kyc.service.ts`**

```typescript
import { db } from '../../db/pool'
import { config } from '../../config'
import { audit } from '../audit/audit.service'
import { documentsService } from './documents.service'
import { tierProcessor } from './tier.processor'
import { httpMLClient } from '../../adapters/ml/HttpMLClient'
import { createAdapter } from '../../adapters/cbs/adapter.factory'
import { MLClient } from '../../adapters/ml/MLClient'
import { CBSAdapter } from '../../adapters/cbs/CBSAdapter'
import { Application, ApplicationStatus, KycTier, DocType } from './kyc.types'
import { Errors } from '../../shared/errors'

function rowToApplication(r: any): Application {
  return {
    id: r.id, applicantMobile: r.applicant_mobile, customerId: r.customer_id, productType: r.product_type,
    status: r.status as ApplicationStatus, kycTier: r.kyc_tier as KycTier, personalDetails: r.personal_details ?? {},
    assignedAgentId: r.assigned_agent_id, cbsAccountNumber: r.cbs_account_number, mlSummary: r.ml_summary,
    rejectionReason: r.rejection_reason, channel: r.channel, createdAt: typeof r.created_at === 'string' ? r.created_at : new Date(r.created_at).toISOString(),
  }
}

function tierFor(productType: string): KycTier {
  return config.kyc.productTiers[productType] ?? 1
}

export const kycService = {
  async createApplication(input: { applicantMobile: string; productType: string; channel: 'whatsapp' | 'api' }): Promise<{ applicationId: string; kycTier: KycTier }> {
    const kycTier = tierFor(input.productType)
    const result = await db.query(
      `INSERT INTO applications (applicant_mobile, product_type, kyc_tier, channel) VALUES ($1, $2, $3, $4) RETURNING id`,
      [input.applicantMobile, input.productType, kycTier, input.channel],
    )
    return { applicationId: result.rows[0].id, kycTier }
  },

  async getApplicantMobile(applicationId: string): Promise<string | null> {
    const r = await db.query(`SELECT applicant_mobile FROM applications WHERE id = $1`, [applicationId])
    return r.rows[0]?.applicant_mobile ?? null
  },

  async getApplication(applicationId: string): Promise<Application | null> {
    const r = await db.query(`SELECT * FROM applications WHERE id = $1`, [applicationId])
    return r.rows[0] ? rowToApplication(r.rows[0]) : null
  },

  async updateDetails(applicationId: string, personalDetails: Record<string, unknown>): Promise<void> {
    await db.query(`UPDATE applications SET personal_details = $2, updated_at = NOW() WHERE id = $1`, [applicationId, JSON.stringify(personalDetails)])
  },

  async addDocument(applicationId: string, docType: DocType, mimeType: string, bytes: Buffer): Promise<{ docId: string }> {
    const { id } = await documentsService.store(applicationId, docType, mimeType, bytes)
    return { docId: id }
  },

  async submit(applicationId: string, deps?: { ml?: MLClient; adapter?: CBSAdapter }): Promise<{ status: ApplicationStatus; cbsAccountNumber?: string }> {
    const application = await this.getApplication(applicationId)
    if (!application) throw Errors.accountNotFound(applicationId)
    await db.query(`UPDATE applications SET status = 'submitted', updated_at = NOW() WHERE id = $1`, [applicationId])

    const ml = deps?.ml ?? httpMLClient
    const adapter = deps?.adapter ?? createAdapter()
    const result = await tierProcessor.process({ ...application, status: 'submitted' }, { ml, adapter })

    await db.query(
      `UPDATE applications SET status = $2, ml_summary = $3, cbs_account_number = $4, updated_at = NOW() WHERE id = $1`,
      [applicationId, result.status, JSON.stringify(result.mlSummary), result.cbsAccountNumber ?? null],
    )
    await audit.log({ actorType: 'customer', actorId: application.applicantMobile, module: 'kyc', operation: 'submit', resourceId: applicationId, status: 'success', metadata: { decision: result.status } })
    return { status: result.status, cbsAccountNumber: result.cbsAccountNumber }
  },

  async getStatus(applicationId: string): Promise<{ status: ApplicationStatus; cbsAccountNumber: string | null; rejectionReason: string | null } | null> {
    const r = await db.query(`SELECT status, cbs_account_number, rejection_reason FROM applications WHERE id = $1`, [applicationId])
    const row = r.rows[0]
    if (!row) return null
    return { status: row.status, cbsAccountNumber: row.cbs_account_number, rejectionReason: row.rejection_reason }
  },

  async listQueue(): Promise<Application[]> {
    const r = await db.query(`SELECT * FROM applications WHERE status = 'under_review' ORDER BY created_at ASC`)
    return r.rows.map(rowToApplication)
  },

  async approve(applicationId: string, agentId: string, deps?: { adapter?: CBSAdapter }): Promise<{ cbsAccountNumber: string }> {
    const application = await this.getApplication(applicationId)
    if (!application) throw Errors.accountNotFound(applicationId)
    const adapter = deps?.adapter ?? createAdapter()
    const { accountNumber } = await adapter.openAccount({
      applicantMobile: application.applicantMobile, productType: application.productType, personalDetails: application.personalDetails,
    })
    await db.query(
      `UPDATE applications SET status = 'approved', cbs_account_number = $2, assigned_agent_id = $3, updated_at = NOW() WHERE id = $1`,
      [applicationId, accountNumber, agentId],
    )
    await audit.log({ actorType: 'agent', actorId: agentId, module: 'kyc', operation: 'approve', resourceId: applicationId, status: 'success' })
    return { cbsAccountNumber: accountNumber }
  },

  async reject(applicationId: string, agentId: string, reason: string): Promise<void> {
    await db.query(
      `UPDATE applications SET status = 'rejected', rejection_reason = $2, assigned_agent_id = $3, updated_at = NOW() WHERE id = $1`,
      [applicationId, reason, agentId],
    )
    await audit.log({ actorType: 'agent', actorId: agentId, module: 'kyc', operation: 'reject', resourceId: applicationId, status: 'success' })
  },
}
```

> `audit.log` accepts `actorType: 'customer' | 'agent' | 'system'`. The audit service's `AuditEntry.actorType` union already includes `'agent'` (Phase 1) — if it does not in the current code, widen it to include `'agent'` as part of this task.

- [ ] **Step 2: Create `onboarding.auth.ts`**

```typescript
import jwt from 'jsonwebtoken'
import { Request, Response, NextFunction } from 'express'
import { config } from '../../config'
import { Errors } from '../../shared/errors'

interface OnboardingPayload { applicationId: string; scope: 'onboarding' }

export function issueOnboardingToken(applicationId: string): string {
  return jwt.sign({ applicationId, scope: 'onboarding' }, config.jwtSecret, { expiresIn: '30m' })
}

export function onboardingMiddleware(req: Request, _res: Response, next: NextFunction) {
  const header = req.headers.authorization
  if (!header?.startsWith('Bearer ')) return next(Errors.unauthorized())
  try {
    const payload = jwt.verify(header.slice(7), config.jwtSecret) as OnboardingPayload
    if (payload.scope !== 'onboarding' || payload.applicationId !== req.params.id) return next(Errors.unauthorized())
    ;(req as any).applicationId = payload.applicationId
    next()
  } catch {
    next(Errors.unauthorized())
  }
}
```

- [ ] **Step 3: Create `kyc.router.ts`**

```typescript
import { Router, Request, Response, NextFunction } from 'express'
import { kycService } from './kyc.service'
import { issueOnboardingToken, onboardingMiddleware } from './onboarding.auth'
import { otpService } from '../auth/otp.service'
import { AppError } from '../../shared/errors'
import { DocType } from './kyc.types'

export const kycRouter = Router()

kycRouter.post('/start', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { mobile, productType } = req.body ?? {}
    if (!mobile || typeof mobile !== 'string' || !productType || typeof productType !== 'string') {
      throw new AppError(400, 'mobile and productType are required', 'VALIDATION_ERROR')
    }
    const { applicationId, kycTier } = await kycService.createApplication({ applicantMobile: mobile, productType, channel: 'api' })
    await otpService.generate(mobile)
    res.status(201).json({ applicationId, kycTier })
  } catch (err) { next(err) }
})

kycRouter.post('/:id/verify-otp', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { otp } = req.body ?? {}
    if (!otp || typeof otp !== 'string') throw new AppError(400, 'otp is required', 'VALIDATION_ERROR')
    const mobile = await kycService.getApplicantMobile(req.params.id)
    if (!mobile) throw new AppError(404, 'application not found', 'NOT_FOUND')
    await otpService.verify(mobile, otp)
    res.json({ token: issueOnboardingToken(req.params.id) })
  } catch (err) { next(err) }
})

kycRouter.put('/:id', onboardingMiddleware, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { personalDetails } = req.body ?? {}
    if (!personalDetails || typeof personalDetails !== 'object') throw new AppError(400, 'personalDetails required', 'VALIDATION_ERROR')
    await kycService.updateDetails(req.params.id, personalDetails)
    res.json({ ok: true })
  } catch (err) { next(err) }
})

kycRouter.post('/:id/documents', onboardingMiddleware, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { docType, mimeType, base64 } = req.body ?? {}
    if (!docType || !mimeType || !base64) throw new AppError(400, 'docType, mimeType, base64 required', 'VALIDATION_ERROR')
    const { docId } = await kycService.addDocument(req.params.id, docType as DocType, mimeType, Buffer.from(base64, 'base64'))
    res.status(201).json({ docId })
  } catch (err) { next(err) }
})

kycRouter.post('/:id/submit', onboardingMiddleware, async (req: Request, res: Response, next: NextFunction) => {
  try {
    res.json(await kycService.submit(req.params.id))
  } catch (err) { next(err) }
})

kycRouter.get('/:id/status', onboardingMiddleware, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const status = await kycService.getStatus(req.params.id)
    if (!status) throw new AppError(404, 'application not found', 'NOT_FOUND')
    res.json(status)
  } catch (err) { next(err) }
})
```

- [ ] **Step 4: Register the router in `app.ts`**

Add import and mount after the requests router:

```typescript
import { kycRouter } from './modules/kyc/kyc.router'
// ...
  app.use('/api/v1/onboarding', kycRouter)
```

- [ ] **Step 5: Write `tests/api/kyc/kyc-router.test.ts`**

```typescript
jest.mock('redis', () => {
  const store: Record<string, string> = {}
  const client = {
    connect: jest.fn().mockResolvedValue(undefined),
    get: jest.fn(async (k: string) => store[k] ?? null),
    set: jest.fn(async (k: string, v: string) => { store[k] = v; return 'OK' }),
    del: jest.fn(async (k: string) => { delete store[k]; return 1 }),
    ttl: jest.fn(async () => 60), incr: jest.fn(async () => 1), expire: jest.fn().mockResolvedValue(1),
  }
  return { createClient: jest.fn(() => client), __store: store }
})

const apps: Record<string, any> = {}
jest.mock('../../../apps/api/src/db/pool', () => ({
  db: {
    query: jest.fn(async (sql: string, params: any[]) => {
      if (/INSERT INTO applications/i.test(sql)) {
        const id = 'app-' + (Object.keys(apps).length + 1)
        apps[id] = { id, applicant_mobile: params[0], product_type: params[1], kyc_tier: params[2], channel: params[3], status: 'draft', personal_details: {}, cbs_account_number: null, rejection_reason: null, customer_id: null, assigned_agent_id: null, ml_summary: null, created_at: '2026-06-19T00:00:00Z' }
        return { rows: [{ id }] }
      }
      if (/SELECT applicant_mobile FROM applications/i.test(sql)) return { rows: apps[params[0]] ? [{ applicant_mobile: apps[params[0]].applicant_mobile }] : [] }
      if (/SELECT \* FROM applications WHERE id/i.test(sql)) return { rows: apps[params[0]] ? [apps[params[0]]] : [] }
      if (/SELECT status, cbs_account_number/i.test(sql)) { const a = apps[params[0]]; return { rows: a ? [{ status: a.status, cbs_account_number: a.cbs_account_number, rejection_reason: a.rejection_reason }] : [] } }
      if (/UPDATE applications SET status = 'submitted'/i.test(sql)) { apps[params[0]].status = 'submitted'; return { rows: [] } }
      if (/UPDATE applications SET status = \$2, ml_summary/i.test(sql)) { apps[params[0]].status = params[1]; apps[params[0]].cbs_account_number = params[3]; return { rows: [] } }
      if (/UPDATE applications SET personal_details/i.test(sql)) { apps[params[0]].personal_details = JSON.parse(params[1]); return { rows: [] } }
      if (/INSERT INTO kyc_documents/i.test(sql)) return { rows: [{ id: 'doc-1' }] }
      return { rows: [] }
    }),
  },
}))

import supertest from 'supertest'
import { createApp } from '../../../apps/api/src/app'
const redis = require('redis')
const request = supertest(createApp())

describe('Onboarding REST API', () => {
  it('rejects update without an onboarding token', async () => {
    const res = await request.put('/api/v1/onboarding/app-x').send({ personalDetails: { name: 'A' } })
    expect(res.status).toBe(401)
  })

  it('runs the full onboarding happy path to an auto-approved Tier 2 account', async () => {
    // start (savings = Tier 2)
    const start = await request.post('/api/v1/onboarding/start').send({ mobile: '919999999999', productType: 'savings' })
    expect(start.status).toBe(201)
    const id = start.body.applicationId
    expect(start.body.kycTier).toBe(2)

    // verify-otp using the OTP the mock stored
    const otp = redis.__store['otp:919999999999']
    const verify = await request.post(`/api/v1/onboarding/${id}/verify-otp`).send({ otp })
    expect(verify.status).toBe(200)
    const token = verify.body.token

    // details + an ID doc + a selfie
    await request.put(`/api/v1/onboarding/${id}`).set('Authorization', `Bearer ${token}`).send({ personalDetails: { name: 'JOHN DOE' } })
    await request.post(`/api/v1/onboarding/${id}/documents`).set('Authorization', `Bearer ${token}`).send({ docType: 'passport', mimeType: 'image/png', base64: Buffer.from('id').toString('base64') })
    await request.post(`/api/v1/onboarding/${id}/documents`).set('Authorization', `Bearer ${token}`).send({ docType: 'selfie', mimeType: 'image/png', base64: Buffer.from('selfie').toString('base64') })

    // submit — uses the default httpMLClient unless we inject; for the router test we rely on the
    // documents.service + tierProcessor running against a fake ML. Provide the fake by mocking the ML client module:
    const submit = await request.post(`/api/v1/onboarding/${id}/submit`).set('Authorization', `Bearer ${token}`)
    expect(submit.status).toBe(200)
    expect(['approved', 'under_review']).toContain(submit.body.status)
  })
})
```

> The submit path calls `tierProcessor` which calls the real `httpMLClient` and `documentsService`. For this router test, add two more `jest.mock`s at the top so submit resolves without network and without a real DB read of bytes:
> ```typescript
> jest.mock('../../../apps/api/src/adapters/ml/HttpMLClient', () => ({ httpMLClient: new (require('../../../apps/api/src/adapters/ml/MLClient').FakeMLClient)({ confidence: 95 }) }))
> jest.mock('../../../apps/api/src/modules/kyc/documents.service', () => ({ documentsService: { store: jest.fn(async () => ({ id: 'doc-1' })), listForApplication: jest.fn(async () => ([{ id: 'idd', docType: 'passport' }, { id: 'self', docType: 'selfie' }])), fetch: jest.fn(async () => ({ bytes: Buffer.from('x'), mimeType: 'image/png', docType: 'passport' })) } }))
> ```
> With the FakeMLClient at confidence 95 and the Mock CBS adapter, the happy-path assertion tightens to `expect(submit.body.status).toBe('approved')` and `expect(submit.body.cbsAccountNumber).toMatch(/^ACC/)`.

- [ ] **Step 6: Run tests + full suite + tsc**

```bash
cd apps/api && npx jest --testPathPattern="kyc-router" --no-coverage && npx jest --no-coverage && npx tsc --noEmit
```

Expected: PASS — kyc-router cases + whole suite green; tsc clean.

- [ ] **Step 7: Commit**

```bash
git add apps/api/src/modules/kyc/kyc.service.ts apps/api/src/modules/kyc/onboarding.auth.ts apps/api/src/modules/kyc/kyc.router.ts apps/api/src/app.ts tests/api/kyc/kyc-router.test.ts
git commit -m "feat: KYC service + onboarding REST API (OTP-gated start/verify/update/docs/submit/status)"
```

---

## Task 7: Agent Module (auth + KYC review)

**Files:**
- Create: `apps/api/src/modules/agent/agent.auth.ts`
- Create: `apps/api/src/modules/agent/agent.middleware.ts`
- Create: `apps/api/src/modules/agent/kyc-review.router.ts`
- Modify: `apps/api/src/app.ts` (register agent router)
- Modify: `apps/api/src/index.ts` (call `ensureSeedAgent()` at startup)
- Create: `tests/api/agent/agent.test.ts`

**Interfaces:**
- Consumes: `db`, `config.jwtSecret`, `kycService`, `documentsService`, `createAdapter`.
- Produces:
  - `agentAuth.hashPassword/verifyPassword/ensureSeedAgent/login`
  - `agentMiddleware` (attaches `req.agentId`)
  - Endpoints: `POST /api/v1/agent/auth/login`, `GET /agent/kyc/queue`, `GET /agent/kyc/:id`, `GET /agent/kyc/:id/documents/:docId`, `POST /agent/kyc/:id/approve`, `POST /agent/kyc/:id/reject`

- [ ] **Step 1: Create `agent.auth.ts`**

```typescript
import { scryptSync, randomBytes, timingSafeEqual } from 'crypto'
import jwt from 'jsonwebtoken'
import { db } from '../../db/pool'
import { config } from '../../config'

export function hashPassword(password: string): string {
  const salt = randomBytes(16)
  const dk = scryptSync(password, salt, 64)
  return `${salt.toString('hex')}:${dk.toString('hex')}`
}

export function verifyPassword(password: string, stored: string): boolean {
  const [saltHex, hashHex] = stored.split(':')
  if (!saltHex || !hashHex) return false
  const dk = scryptSync(password, Buffer.from(saltHex, 'hex'), 64)
  const expected = Buffer.from(hashHex, 'hex')
  return dk.length === expected.length && timingSafeEqual(dk, expected)
}

export const agentAuth = {
  async ensureSeedAgent(): Promise<void> {
    const username = process.env.AGENT_SEED_USERNAME ?? 'demo-agent'
    const password = process.env.AGENT_SEED_PASSWORD ?? 'demo-agent-pass'
    const existing = await db.query(`SELECT id FROM agents WHERE username = $1`, [username])
    if (existing.rows.length) return
    await db.query(`INSERT INTO agents (username, password_hash, role) VALUES ($1, $2, 'agent')`, [username, hashPassword(password)])
  },

  async login(username: string, password: string): Promise<{ token: string } | null> {
    const r = await db.query(`SELECT id, password_hash, role FROM agents WHERE username = $1`, [username])
    const row = r.rows[0]
    if (!row || !verifyPassword(password, row.password_hash)) return null
    const token = jwt.sign({ agentId: row.id, role: row.role }, config.jwtSecret, { expiresIn: '8h' })
    return { token }
  },
}
```

- [ ] **Step 2: Create `agent.middleware.ts`**

```typescript
import jwt from 'jsonwebtoken'
import { Request, Response, NextFunction } from 'express'
import { config } from '../../config'
import { Errors } from '../../shared/errors'

export function agentMiddleware(req: Request, _res: Response, next: NextFunction) {
  const header = req.headers.authorization
  if (!header?.startsWith('Bearer ')) return next(Errors.unauthorized())
  try {
    const payload = jwt.verify(header.slice(7), config.jwtSecret) as { agentId: string; role: string }
    if (payload.role !== 'agent') return next(Errors.forbidden())
    ;(req as any).agentId = payload.agentId
    next()
  } catch {
    next(Errors.unauthorized())
  }
}
```

- [ ] **Step 3: Create `kyc-review.router.ts`**

```typescript
import { Router, Request, Response, NextFunction } from 'express'
import { agentMiddleware } from './agent.middleware'
import { agentAuth } from './agent.auth'
import { kycService } from '../kyc/kyc.service'
import { documentsService } from '../kyc/documents.service'
import { AppError, Errors } from '../../shared/errors'

export const agentRouter = Router()

agentRouter.post('/auth/login', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { username, password } = req.body ?? {}
    if (!username || !password) throw new AppError(400, 'username and password required', 'VALIDATION_ERROR')
    const result = await agentAuth.login(username, password)
    if (!result) throw Errors.unauthorized()
    res.json(result)
  } catch (err) { next(err) }
})

agentRouter.get('/kyc/queue', agentMiddleware, async (_req: Request, res: Response, next: NextFunction) => {
  try {
    res.json(await kycService.listQueue())
  } catch (err) { next(err) }
})

agentRouter.get('/kyc/:id', agentMiddleware, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const application = await kycService.getApplication(req.params.id)
    if (!application) throw new AppError(404, 'application not found', 'NOT_FOUND')
    const documents = await documentsService.listForApplication(req.params.id)
    res.json({ application, documents })
  } catch (err) { next(err) }
})

agentRouter.get('/kyc/:id/documents/:docId', agentMiddleware, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const doc = await documentsService.fetch(req.params.docId)
    if (!doc) throw new AppError(404, 'document not found', 'NOT_FOUND')
    res.setHeader('Content-Type', doc.mimeType)
    res.send(doc.bytes)
  } catch (err) { next(err) }
})

agentRouter.post('/kyc/:id/approve', agentMiddleware, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const agentId = (req as any).agentId
    res.json(await kycService.approve(req.params.id, agentId))
  } catch (err) { next(err) }
})

agentRouter.post('/kyc/:id/reject', agentMiddleware, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { reason } = req.body ?? {}
    if (!reason || typeof reason !== 'string') throw new AppError(400, 'reason is required', 'VALIDATION_ERROR')
    await kycService.reject(req.params.id, (req as any).agentId, reason)
    res.json({ ok: true })
  } catch (err) { next(err) }
})
```

- [ ] **Step 4: Register router + seed call**

In `app.ts` add import + mount after the onboarding router:

```typescript
import { agentRouter } from './modules/agent/kyc-review.router'
// ...
  app.use('/api/v1/agent', agentRouter)
```

In `index.ts`, after the adapter init / before/after `app.listen`, call the seed (best-effort, non-fatal):

```typescript
import { agentAuth } from './modules/agent/agent.auth'
// inside the async bootstrap, after DB is reachable:
agentAuth.ensureSeedAgent().catch(err => console.error('seed agent failed', err))
```

- [ ] **Step 5: Write `tests/api/agent/agent.test.ts`**

```typescript
const agents: any[] = []
const apps: Record<string, any> = {
  'app-1': { id: 'app-1', applicant_mobile: '911', product_type: 'current', kyc_tier: 1, status: 'under_review', personal_details: {}, cbs_account_number: null, rejection_reason: null, customer_id: null, assigned_agent_id: null, ml_summary: null, channel: 'api', created_at: '2026-06-19T00:00:00Z' },
}
jest.mock('../../../apps/api/src/db/pool', () => ({
  db: {
    query: jest.fn(async (sql: string, params: any[]) => {
      if (/INSERT INTO agents/i.test(sql)) { agents.push({ id: 'agent-1', username: params[0], password_hash: params[1], role: 'agent' }); return { rows: [] } }
      if (/SELECT id FROM agents WHERE username/i.test(sql)) { const a = agents.find(x => x.username === params[0]); return { rows: a ? [{ id: a.id }] : [] } }
      if (/SELECT id, password_hash, role FROM agents/i.test(sql)) { const a = agents.find(x => x.username === params[0]); return { rows: a ? [a] : [] } }
      if (/SELECT \* FROM applications WHERE status = 'under_review'/i.test(sql)) return { rows: Object.values(apps).filter((a: any) => a.status === 'under_review') }
      if (/SELECT \* FROM applications WHERE id/i.test(sql)) return { rows: apps[params[0]] ? [apps[params[0]]] : [] }
      if (/UPDATE applications SET status = 'approved'/i.test(sql)) { apps[params[0]].status = 'approved'; apps[params[0]].cbs_account_number = params[1]; return { rows: [] } }
      if (/UPDATE applications SET status = 'rejected'/i.test(sql)) { apps[params[0]].status = 'rejected'; apps[params[0]].rejection_reason = params[1]; return { rows: [] } }
      return { rows: [] }
    }),
  },
}))
jest.mock('../../../apps/api/src/modules/kyc/documents.service', () => ({
  documentsService: { listForApplication: jest.fn(async () => []), fetch: jest.fn(async () => null) },
}))

import supertest from 'supertest'
import { createApp } from '../../../apps/api/src/app'
import { agentAuth } from '../../../apps/api/src/modules/agent/agent.auth'
const request = supertest(createApp())

beforeAll(async () => { await agentAuth.ensureSeedAgent() })

async function token(): Promise<string> {
  const res = await request.post('/api/v1/agent/auth/login').send({ username: 'demo-agent', password: 'demo-agent-pass' })
  return res.body.token
}

describe('Agent module', () => {
  it('rejects login with a bad password', async () => {
    const res = await request.post('/api/v1/agent/auth/login').send({ username: 'demo-agent', password: 'wrong' })
    expect(res.status).toBe(401)
  })

  it('issues a token on valid login and lists the review queue', async () => {
    const t = await token()
    expect(t).toBeTruthy()
    const queue = await request.get('/api/v1/agent/kyc/queue').set('Authorization', `Bearer ${t}`)
    expect(queue.status).toBe(200)
    expect(queue.body.length).toBeGreaterThan(0)
  })

  it('rejects the queue without an agent token', async () => {
    const res = await request.get('/api/v1/agent/kyc/queue')
    expect(res.status).toBe(401)
  })

  it('approves an application and creates a CBS account', async () => {
    const t = await token()
    const res = await request.post('/api/v1/agent/kyc/app-1/approve').set('Authorization', `Bearer ${t}`)
    expect(res.status).toBe(200)
    expect(res.body.cbsAccountNumber).toMatch(/^ACC/)
  })

  it('requires a reason to reject', async () => {
    const t = await token()
    const res = await request.post('/api/v1/agent/kyc/app-1/reject').set('Authorization', `Bearer ${t}`).send({})
    expect(res.status).toBe(400)
  })
})
```

- [ ] **Step 6: Run tests + full suite + tsc**

```bash
cd apps/api && npx jest --testPathPattern="agent" --no-coverage && npx jest --no-coverage && npx tsc --noEmit
```

Expected: PASS — agent cases + whole suite green; tsc clean.

- [ ] **Step 7: Commit**

```bash
git add apps/api/src/modules/agent/ apps/api/src/app.ts apps/api/src/index.ts tests/api/agent/agent.test.ts
git commit -m "feat: agent module — scrypt auth, agent JWT, KYC review/approve/reject endpoints"
```

---

## Task 8: WhatsApp Image Handling + Onboarding Flow

**Files:**
- Modify: `apps/api/src/modules/whatsapp/types.ts` (image message)
- Modify: `apps/api/src/modules/whatsapp/adapters/MetaCloudAdapter.ts` (normalize image + `downloadMedia`)
- Modify: `apps/api/src/modules/conversation/types.ts` (FlowId + `'onboarding'`)
- Modify: `apps/api/src/modules/conversation/message.builder.ts` (menu row)
- Modify: `apps/api/src/modules/conversation/flows/idle.flow.ts` (MENU_MAP)
- Modify: `apps/api/src/modules/conversation/flow.router.ts` (import onboarding.flow)
- Create: `apps/api/src/modules/conversation/flows/onboarding.flow.ts`
- Create: `tests/api/conversation/flows/onboarding.flow.test.ts`

**Interfaces:**
- Consumes: `kycService`, `metaCloudAdapter.downloadMedia`, builders, `Flow`/`FlowResult`/`registerFlow`.
- Produces: `onboardingFlow` (`id:'onboarding'`, `requiresAuth:false`), `MetaCloudAdapter.downloadMedia(mediaId): Promise<{ buffer: Buffer; mimeType: string }>`, `NormalizedMessage` image variant.

- [ ] **Step 1: Extend `NormalizedMessage` in `whatsapp/types.ts`**

```typescript
export interface NormalizedMessage {
  from: string
  messageId: string
  type: 'text' | 'button_reply' | 'list_reply' | 'image'
  text?: string
  buttonId?: string
  listId?: string
  mediaId?: string
  mimeType?: string
  timestamp: number
}
```

- [ ] **Step 2: Handle image in `MetaCloudAdapter.normalize` + add `downloadMedia`**

In `normalize`, before the final `return null`, add:

```typescript
      if (message.type === 'image') {
        return { ...base, type: 'image', mediaId: message.image?.id, mimeType: message.image?.mime_type }
      }
```

Add the method to the class:

```typescript
  async downloadMedia(mediaId: string): Promise<{ buffer: Buffer; mimeType: string }> {
    const metaRes = await fetch(`${GRAPH}/${mediaId}`, { headers: this.authHeader })
    if (!metaRes.ok) throw new Error(`WhatsApp media lookup failed: ${metaRes.status}`)
    const meta = (await metaRes.json()) as { url: string; mime_type: string }
    const binRes = await fetch(meta.url, { headers: this.authHeader })
    if (!binRes.ok) throw new Error(`WhatsApp media download failed: ${binRes.status}`)
    const buffer = Buffer.from(await binRes.arrayBuffer())
    return { buffer, mimeType: meta.mime_type }
  }
```

Also add `downloadMedia` to the `WhatsAppAdapter` interface in `adapters/WhatsAppAdapter.ts`:

```typescript
  downloadMedia(mediaId: string): Promise<{ buffer: Buffer; mimeType: string }>
```

- [ ] **Step 3: Add `'onboarding'` to `FlowId` + a menu row + MENU_MAP entry**

`conversation/types.ts` — add to the `FlowId` union: `| 'onboarding'`.

`message.builder.ts` `buildMainMenu` — add a new section before "Service Requests":

```typescript
    { title: 'Onboarding', rows: [ { id: 'menu_open_account', title: 'Open an Account' } ] },
```

`idle.flow.ts` `MENU_MAP` — add: `menu_open_account: 'onboarding',`.

- [ ] **Step 4: Write failing test `tests/api/conversation/flows/onboarding.flow.test.ts`**

```typescript
jest.mock('redis', () => {
  const store: Record<string, string> = {}
  const client = { connect: jest.fn().mockResolvedValue(undefined), get: jest.fn(async (k: string) => store[k] ?? null), set: jest.fn(async (k: string, v: string) => { store[k] = v; return 'OK' }), del: jest.fn(async () => 1), ttl: jest.fn(async () => 60), incr: jest.fn(async () => 1), expire: jest.fn().mockResolvedValue(1) }
  return { createClient: jest.fn(() => client) }
})
jest.mock('../../../../apps/api/src/db/pool', () => ({ db: { query: jest.fn().mockResolvedValue({ rows: [] }) } }))
jest.mock('../../../../apps/api/src/modules/kyc/kyc.service', () => ({
  kycService: {
    createApplication: jest.fn(async () => ({ applicationId: 'app-1', kycTier: 2 })),
    updateDetails: jest.fn(async () => {}),
    addDocument: jest.fn(async () => ({ docId: 'doc-1' })),
    submit: jest.fn(async () => ({ status: 'approved', cbsAccountNumber: 'ACC2002' })),
  },
}))
jest.mock('../../../../apps/api/src/modules/whatsapp/adapters/MetaCloudAdapter', () => ({
  metaCloudAdapter: { downloadMedia: jest.fn(async () => ({ buffer: Buffer.from('img'), mimeType: 'image/jpeg' })) },
}))

import { onboardingFlow } from '../../../../apps/api/src/modules/conversation/flows/onboarding.flow'
import { ConversationSession } from '../../../../apps/api/src/modules/conversation/types'
import { kycService } from '../../../../apps/api/src/modules/kyc/kyc.service'

function session(state: string, data: Record<string, unknown> = {}): ConversationSession {
  return { mobile: '919999999999', flowId: 'onboarding', flowState: state, flowData: data }
}
const txt = (text: string) => ({ from: '919999999999', messageId: 'm', type: 'text' as const, text, timestamp: 0 })
const btn = (id: string) => ({ from: '919999999999', messageId: 'm', type: 'button_reply' as const, buttonId: id, timestamp: 0 })
const img = () => ({ from: '919999999999', messageId: 'm', type: 'image' as const, mediaId: 'media-1', mimeType: 'image/jpeg', timestamp: 0 })

describe('onboardingFlow', () => {
  it('start asks for product type (buttons)', async () => {
    const res = await onboardingFlow.step(session('start'), txt(''))
    expect(res.outbound?.kind).toBe('buttons')
    expect(res.session.flowState).toBe('await_product')
  })

  it('product selection creates the application and asks for name', async () => {
    const res = await onboardingFlow.step(session('await_product'), btn('product_savings'))
    expect(kycService.createApplication).toHaveBeenCalled()
    expect(res.session.flowData.applicationId).toBe('app-1')
    expect(res.session.flowState).toBe('await_name')
  })

  it('re-prompts for a photo if a non-image arrives at await_id_doc', async () => {
    const res = await onboardingFlow.step(session('await_id_doc', { applicationId: 'app-1' }), txt('not a photo'))
    expect(res.outbound?.kind).toBe('text')
    expect(res.session.flowState).toBe('await_id_doc')
  })

  it('stores the ID image and advances to await_selfie', async () => {
    const res = await onboardingFlow.step(session('await_id_doc', { applicationId: 'app-1' }), img())
    expect(kycService.addDocument).toHaveBeenCalledWith('app-1', 'passport', 'image/jpeg', expect.any(Buffer))
    expect(res.session.flowState).toBe('await_selfie')
  })

  it('confirm YES submits and replies with the account number on auto-approve', async () => {
    const res = await onboardingFlow.step(session('await_confirm', { applicationId: 'app-1' }), btn('confirm_yes'))
    expect(kycService.submit).toHaveBeenCalledWith('app-1')
    expect(res.outbound?.kind).toBe('text')
    if (res.outbound?.kind === 'text') expect(res.outbound.body).toMatch(/ACC2002/)
    expect(res.session.flowId).toBe('idle')
  })
})
```

- [ ] **Step 5: Run — verify fail**

```bash
cd apps/api && npx jest --testPathPattern="onboarding.flow" --no-coverage
```

Expected: FAIL — cannot find `onboarding.flow`.

- [ ] **Step 6: Create `onboarding.flow.ts`**

```typescript
import { Flow, FlowResult } from '../flow'
import { registerFlow } from '../flow.router'
import { ConversationSession } from '../types'
import { NormalizedMessage } from '../../whatsapp/types'
import { metaCloudAdapter } from '../../whatsapp/adapters/MetaCloudAdapter'
import { kycService } from '../../kyc/kyc.service'
import { buildText, buildButtons } from '../message.builder'

const reset = (s: ConversationSession): ConversationSession => ({ ...s, flowId: 'idle', flowState: 'menu', flowData: {} })

export const onboardingFlow: Flow = {
  id: 'onboarding',
  requiresAuth: false,
  async step(session: ConversationSession, msg: NormalizedMessage): Promise<FlowResult> {
    const state = session.flowState
    const data = session.flowData

    if (state === 'start') {
      return { session: { ...session, flowState: 'await_product' },
        outbound: buildButtons('Which account would you like to open?', [{ id: 'product_savings', title: 'Savings' }, { id: 'product_current', title: 'Current' }]) }
    }

    if (state === 'await_product') {
      const product = msg.type === 'button_reply' && msg.buttonId === 'product_current' ? 'current'
        : msg.type === 'button_reply' && msg.buttonId === 'product_savings' ? 'savings' : null
      if (!product) return { session, outbound: buildButtons('Please choose an account type:', [{ id: 'product_savings', title: 'Savings' }, { id: 'product_current', title: 'Current' }]) }
      const { applicationId } = await kycService.createApplication({ applicantMobile: session.mobile, productType: product, channel: 'whatsapp' })
      return { session: { ...session, flowState: 'await_name', flowData: { applicationId, product } }, outbound: buildText('Please enter your full name:') }
    }

    if (state === 'await_name') {
      const name = (msg.text ?? '').trim()
      if (!name) return { session, outbound: buildText('Please enter your full name:') }
      return { session: { ...session, flowState: 'await_dob', flowData: { ...data, name } }, outbound: buildText('Date of birth (DD/MM/YYYY):') }
    }

    if (state === 'await_dob') {
      const dob = (msg.text ?? '').trim()
      if (!dob) return { session, outbound: buildText('Please enter your date of birth (DD/MM/YYYY):') }
      return { session: { ...session, flowState: 'await_address', flowData: { ...data, dob } }, outbound: buildText('Your residential address:') }
    }

    if (state === 'await_address') {
      const address = (msg.text ?? '').trim()
      if (!address) return { session, outbound: buildText('Please enter your address:') }
      const personalDetails = { name: data.name, dob: data.dob, address }
      await kycService.updateDetails(data.applicationId as string, personalDetails)
      return { session: { ...session, flowState: 'await_id_doc', flowData: { ...data, address } }, outbound: buildText('Please send a photo of your ID document.') }
    }

    if (state === 'await_id_doc') {
      if (msg.type !== 'image' || !msg.mediaId) return { session, outbound: buildText('Please send a photo of your ID document.') }
      const { buffer, mimeType } = await metaCloudAdapter.downloadMedia(msg.mediaId)
      await kycService.addDocument(data.applicationId as string, 'passport', mimeType, buffer)
      return { session: { ...session, flowState: 'await_selfie' }, outbound: buildText('Now please send a selfie.') }
    }

    if (state === 'await_selfie') {
      if (msg.type !== 'image' || !msg.mediaId) return { session, outbound: buildText('Please send a selfie photo.') }
      const { buffer, mimeType } = await metaCloudAdapter.downloadMedia(msg.mediaId)
      await kycService.addDocument(data.applicationId as string, 'selfie', mimeType, buffer)
      return { session: { ...session, flowState: 'await_confirm' },
        outbound: buildButtons('Submit your application?', [{ id: 'confirm_yes', title: 'Submit' }, { id: 'confirm_no', title: 'Cancel' }]) }
    }

    // await_confirm
    if (msg.type === 'button_reply' && msg.buttonId === 'confirm_yes') {
      const result = await kycService.submit(data.applicationId as string)
      const body = result.status === 'approved'
        ? `Congratulations! Your account is open. Account number: ${result.cbsAccountNumber}`
        : 'Thank you. Your application is under review — we will notify you once a banker has checked it.'
      return { session: reset(session), outbound: buildText(body) }
    }
    if (msg.type === 'button_reply' && msg.buttonId === 'confirm_no') {
      return { session: reset(session), outbound: buildText('Application cancelled. Type "menu" for options.') }
    }
    return { session, outbound: buildButtons('Submit your application?', [{ id: 'confirm_yes', title: 'Submit' }, { id: 'confirm_no', title: 'Cancel' }]) }
  },
}

registerFlow(onboardingFlow)
```

- [ ] **Step 7: Import the flow in `flow.router.ts`**

Append below the existing flow imports:

```typescript
import './flows/onboarding.flow'
```

- [ ] **Step 8: Run flow tests + full suite + tsc**

```bash
cd apps/api && npx jest --testPathPattern="onboarding.flow" --no-coverage && npx jest --no-coverage && npx tsc --noEmit
```

Expected: PASS — onboarding flow cases + whole suite green; tsc clean.

- [ ] **Step 9: Commit**

```bash
git add apps/api/src/modules/whatsapp/ apps/api/src/modules/conversation/ tests/api/conversation/flows/onboarding.flow.test.ts
git commit -m "feat: WhatsApp onboarding flow + image-message handling + Meta media download"
```

---

## Task 9: End-to-End Docker Compose Verify

**Files:** No new files — integration verification only.

- [ ] **Step 1: Add the ML env vars to `.env`**

Append to the existing `.env` (gitignored): `ML_ENGINE=stub` and `ML_SERVICE_URL=http://ml-service:8000` (and optionally `AGENT_SEED_USERNAME` / `AGENT_SEED_PASSWORD`, else defaults `demo-agent` / `demo-agent-pass` are used).

- [ ] **Step 2: Rebuild and start the stack (now includes ml-service)**

```bash
docker compose up --build -d
docker compose ps
```

Expected: all services `Up`, including `ml-service` (healthy). The `api` waits for `ml-service` healthy.

- [ ] **Step 3: Run migrations V5–V7**

```bash
docker compose run --rm flyway
```

Expected: `Successfully applied 3 migrations` (V5, V6, V7) or all 7 on a fresh DB.

- [ ] **Step 4: Verify the ML service is reachable internally (and NOT exposed)**

```bash
docker compose exec api sh -c "curl -fs http://ml-service:8000/health"
curl -s -o /dev/null -w "%{http_code}" http://localhost:8000/health || echo "  (good: not published on host)"
```

Expected: internal call returns `{"status":"ok"}`; the host has no port 8000.

- [ ] **Step 5: Tier 2 auto-approval via onboarding REST (savings)**

```bash
APP=$(curl -s -X POST http://localhost/api/v1/onboarding/start -H 'Content-Type: application/json' -d '{"mobile":"918888888888","productType":"savings"}')
ID=$(echo "$APP" | jq -r '.applicationId')
OTP=$(docker compose logs api | grep -i 'OTP generated' | tail -1 | grep -oE '[0-9]{6}' | tail -1)
TOK=$(curl -s -X POST http://localhost/api/v1/onboarding/$ID/verify-otp -H 'Content-Type: application/json' -d "{\"otp\":\"$OTP\"}" | jq -r '.token')
curl -s -X PUT http://localhost/api/v1/onboarding/$ID -H "Authorization: Bearer $TOK" -H 'Content-Type: application/json' -d '{"personalDetails":{"name":"JOHN DOE","dob":"1990-01-01","address":"1 Demo St"}}'
B64=$(printf 'fake-image' | base64)
curl -s -X POST http://localhost/api/v1/onboarding/$ID/documents -H "Authorization: Bearer $TOK" -H 'Content-Type: application/json' -d "{\"docType\":\"passport\",\"mimeType\":\"image/png\",\"base64\":\"$B64\"}"
curl -s -X POST http://localhost/api/v1/onboarding/$ID/documents -H "Authorization: Bearer $TOK" -H 'Content-Type: application/json' -d "{\"docType\":\"selfie\",\"mimeType\":\"image/png\",\"base64\":\"$B64\"}"
curl -s -X POST http://localhost/api/v1/onboarding/$ID/submit -H "Authorization: Bearer $TOK"
```

Expected: submit returns `{"status":"approved","cbsAccountNumber":"ACC...."}` (stub ML returns high confidence → Tier 2 auto-approve).

- [ ] **Step 6: Tier 1 escalation + agent approval (current account)**

```bash
APP1=$(curl -s -X POST http://localhost/api/v1/onboarding/start -H 'Content-Type: application/json' -d '{"mobile":"917777777777","productType":"current"}')
ID1=$(echo "$APP1" | jq -r '.applicationId')
OTP1=$(docker compose logs api | grep -i 'OTP generated' | tail -1 | grep -oE '[0-9]{6}' | tail -1)
TOK1=$(curl -s -X POST http://localhost/api/v1/onboarding/$ID1/verify-otp -H 'Content-Type: application/json' -d "{\"otp\":\"$OTP1\"}" | jq -r '.token')
curl -s -X PUT http://localhost/api/v1/onboarding/$ID1 -H "Authorization: Bearer $TOK1" -H 'Content-Type: application/json' -d '{"personalDetails":{"name":"JANE ROE"}}'
curl -s -X POST http://localhost/api/v1/onboarding/$ID1/submit -H "Authorization: Bearer $TOK1"   # → under_review (Tier 1)

AGENT=$(curl -s -X POST http://localhost/api/v1/agent/auth/login -H 'Content-Type: application/json' -d '{"username":"demo-agent","password":"demo-agent-pass"}' | jq -r '.token')
curl -s http://localhost/api/v1/agent/kyc/queue -H "Authorization: Bearer $AGENT"          # ID1 present
curl -s -X POST http://localhost/api/v1/agent/kyc/$ID1/approve -H "Authorization: Bearer $AGENT"
```

Expected: submit returns `under_review`; the queue lists `$ID1`; approve returns `{"cbsAccountNumber":"ACC...."}`.

- [ ] **Step 7: Tidy + commit verification notes**

```bash
docker compose down
git commit -m "chore: verify Phase 3 stack end-to-end — ML service, Tier 2 auto-approve, Tier 1 agent approval" --allow-empty
```

---

## Self-Review

**Spec coverage (spec §1–§11):**

| Spec requirement | Task |
|---|---|
| Python FastAPI ML service, mock-first, 5 endpoints + health, confidence | Task 1 |
| `ML_ENGINE` stub/real selector; `_stub` directive | Task 1 |
| Internal-only ML service (no published port / nginx route) | Task 2 (compose), Task 9 (verify) |
| Node `MLClient` interface + `HttpMLClient` + `FakeMLClient` | Task 2 |
| Config: `ml`, `kyc.thresholds`, `productTiers` | Task 2 |
| `openAccount` on CBSAdapter + Mock + Flexcube | Task 3 |
| `encryptBuffer`/`decryptBuffer` (AES-256-GCM) | Task 4 |
| Migrations V5 applications / V6 kyc_documents / V7 agents | Task 4 |
| Encrypted document storage (store/fetch/list) | Task 4 |
| Tier 1 → queue; Tier 2 → ML auto-approve/escalate per thresholds | Task 5 |
| KYC application lifecycle (create/update/docs/submit/status) | Task 6 |
| Onboarding REST API + onboarding OTP gate | Task 6 |
| Agent auth (scrypt, agent JWT, distinct role) + seed | Task 7 |
| Agent KYC review (queue/view/documents/approve→openAccount/reject+reason) | Task 7 |
| Audit log on KYC + agent actions (`actorType:'agent'`) | Task 6, Task 7 |
| WhatsApp image messages + `downloadMedia` | Task 8 |
| WhatsApp onboarding flow (product→details→ID→selfie→confirm→submit) | Task 8 |
| Main-menu "Open an Account" entry | Task 8 |
| ML internal-only; documents never logged; PII masked; mandatory reject reason | Tasks 1–9 (constraints) |
| E2E: ML health, Tier 2 auto-approve, Tier 1 agent approval | Task 9 |

**Placeholder scan:** No `TBD`/`TODO`/"handle edge cases". Every code step has full source; every test step has assertions. The `real.py` engine raising `NotImplementedError` is intentional (spec: skeleton, not wired).

**Type consistency:** `OcrFields` defined once (Task 2 `MLClient.ts`) and reused by `kyc.types.ts` and the stub. `Application`/`KycDocument`/enums defined once (Task 4) and consumed by tier.processor, kyc.service, agent router. `MLClient` defined once (Task 2), implemented by `HttpMLClient` + `FakeMLClient`, consumed by tier.processor + kyc.service. `OpenAccountRequest` defined once (Task 3), used by tier.processor + kyc.service. `openAccount` return `{ accountNumber }` is consistent across Mock/Flexcube/processor/service.

**Gaps closed during review:**
1. Agent seed avoids a hand-written SQL hash by using code-side idempotent `ensureSeedAgent()` (Task 7) — keeps the scrypt format owned by the verifier.
2. `submit` and `tier.processor` accept injectable `{ ml, adapter }` so router/flow tests run against `FakeMLClient` + Mock CBS without network (Tasks 5, 6).
3. `audit.service` `actorType` widened to include `'agent'` if not already present (noted in Task 6).
4. Onboarding uses its own scoped JWT (`onboarding.auth.ts`) distinct from customer and agent tokens, with `applicationId` binding enforced in middleware (Task 6).
