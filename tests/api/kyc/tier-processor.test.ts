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
