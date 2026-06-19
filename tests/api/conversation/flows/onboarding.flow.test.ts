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
