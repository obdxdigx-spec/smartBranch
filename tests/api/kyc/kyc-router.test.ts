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

jest.mock('../../../apps/api/src/adapters/ml/HttpMLClient', () => ({ httpMLClient: new (require('../../../apps/api/src/adapters/ml/MLClient').FakeMLClient)({ confidence: 95 }) }))
jest.mock('../../../apps/api/src/modules/kyc/documents.service', () => ({ documentsService: { store: jest.fn(async () => ({ id: 'doc-1' })), listForApplication: jest.fn(async () => ([{ id: 'idd', docType: 'passport' }, { id: 'self', docType: 'selfie' }])), fetch: jest.fn(async () => ({ bytes: Buffer.from('x'), mimeType: 'image/png', docType: 'passport' })) } }))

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

    // submit — FakeMLClient at confidence 95 + Mock adapter → auto-approve
    const submit = await request.post(`/api/v1/onboarding/${id}/submit`).set('Authorization', `Bearer ${token}`)
    expect(submit.status).toBe(200)
    expect(submit.body.status).toBe('approved')
    expect(submit.body.cbsAccountNumber).toMatch(/^ACC/)
  })

  it('rejects an onboarding token used against a different application id (cross-application boundary)', async () => {
    // Obtain a valid token for a freshly created application
    const start = await request.post('/api/v1/onboarding/start').send({ mobile: '919111111111', productType: 'savings' })
    expect(start.status).toBe(201)
    const id = start.body.applicationId

    const otp = redis.__store[`otp:919111111111`]
    const verify = await request.post(`/api/v1/onboarding/${id}/verify-otp`).send({ otp })
    expect(verify.status).toBe(200)
    const token = verify.body.token

    // Use that token against a DIFFERENT application id
    const res = await request
      .put(`/api/v1/onboarding/app-other-id`)
      .set('Authorization', `Bearer ${token}`)
      .send({ personalDetails: { name: 'X' } })
    expect(res.status).toBe(401)
  })
})
