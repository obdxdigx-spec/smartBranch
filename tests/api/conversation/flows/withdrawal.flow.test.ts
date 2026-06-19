jest.mock('redis', () => {
  const store: Record<string, string> = {}
  const client = {
    connect: jest.fn().mockResolvedValue(undefined),
    get: jest.fn(async (k: string) => store[k] ?? null),
    set: jest.fn(async (k: string, v: string) => { store[k] = v; return 'OK' }),
    del: jest.fn(async (k: string) => { delete store[k]; return 1 }),
    ttl: jest.fn(async () => 60),
    incr: jest.fn(async (k: string) => { const n = parseInt(store[k] ?? '0', 10) + 1; store[k] = String(n); return n }),
    expire: jest.fn().mockResolvedValue(1),
  }
  return { createClient: jest.fn(() => client) }
})
jest.mock('../../../../apps/api/src/db/pool', () => ({
  db: { query: jest.fn().mockResolvedValue({ rows: [{ id: 'req-1' }] }) },
}))

import { withdrawalFlow } from '../../../../apps/api/src/modules/conversation/flows/withdrawal.flow'
import { ConversationSession } from '../../../../apps/api/src/modules/conversation/types'

function singleAccountSession(): ConversationSession {
  return {
    mobile: '919999999999', customerId: 'CUST001', jwtToken: 'token',
    accounts: [{ id: 'ACC001', customerId: 'CUST001', type: 'savings', currency: 'INR', balance: 1, availableBalance: 1, status: 'active', productName: 'Savings' }],
    flowId: 'withdrawal', flowState: 'start', flowData: {},
  }
}
const m = (text: string, type: 'text' | 'button_reply' = 'text', buttonId?: string) => ({ from: '91', messageId: 'm', type, text, buttonId, timestamp: 0 } as any)

describe('withdrawalFlow', () => {
  it('collects details and creates a request on confirm', async () => {
    let res = await withdrawalFlow.step(singleAccountSession(), m(''))
    expect(res.session.flowState).toBe('await_amount')
    res = await withdrawalFlow.step(res.session, m('5000'))
    expect(res.session.flowState).toBe('await_branch')
    res = await withdrawalFlow.step(res.session, m('MG Road'))
    expect(res.session.flowState).toBe('await_slot')
    res = await withdrawalFlow.step(res.session, m('25/06/2026 11:00'))
    expect(res.session.flowState).toBe('await_confirm')
    expect(res.outbound?.kind).toBe('buttons')
    res = await withdrawalFlow.step(res.session, m('', 'button_reply', 'confirm_yes'))
    expect(res.outbound?.kind).toBe('text')
    if (res.outbound?.kind === 'text') expect(res.outbound.body).toMatch(/SB-\d{8}-\d{5}/)
    expect(res.session.flowId).toBe('idle')
  })

  it('cancels on the No button', async () => {
    const s = { ...singleAccountSession(), flowState: 'await_confirm', activeAccountId: 'ACC001', flowData: { amount: 5000, branch: 'X', slot: 'Y' } }
    const res = await withdrawalFlow.step(s, m('', 'button_reply', 'confirm_no'))
    if (res.outbound?.kind === 'text') expect(res.outbound.body).toMatch(/cancelled/i)
    expect(res.session.flowId).toBe('idle')
  })

  it('rejects an invalid amount', async () => {
    const s = { ...singleAccountSession(), flowState: 'await_amount', activeAccountId: 'ACC001' }
    const res = await withdrawalFlow.step(s, m('abc'))
    expect(res.session.flowState).toBe('await_amount')
  })
})
