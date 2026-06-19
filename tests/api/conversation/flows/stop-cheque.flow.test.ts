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

import { stopChequeFlow } from '../../../../apps/api/src/modules/conversation/flows/stop-cheque.flow'
import { ConversationSession } from '../../../../apps/api/src/modules/conversation/types'

function singleAccountSession(): ConversationSession {
  return {
    mobile: '919999999999', customerId: 'CUST001', jwtToken: 'token',
    accounts: [{ id: 'ACC001', customerId: 'CUST001', type: 'savings', currency: 'INR', balance: 1, availableBalance: 1, status: 'active', productName: 'Savings' }],
    flowId: 'stop_cheque', flowState: 'start', flowData: {},
  }
}
const m = (text: string, type: 'text' | 'button_reply' = 'text', buttonId?: string) => ({ from: '91', messageId: 'm', type, text, buttonId, timestamp: 0 } as any)

describe('stopChequeFlow', () => {
  it('collects cheque number + reason and creates a request', async () => {
    let res = await stopChequeFlow.step(singleAccountSession(), m(''))
    expect(res.session.flowState).toBe('await_cheque_num')
    res = await stopChequeFlow.step(res.session, m('123456'))
    expect(res.session.flowState).toBe('await_reason')
    expect(res.outbound?.kind).toBe('buttons')
    res = await stopChequeFlow.step(res.session, m('', 'button_reply', 'reason_lost'))
    expect(res.session.flowState).toBe('await_confirm')
    res = await stopChequeFlow.step(res.session, m('', 'button_reply', 'confirm_yes'))
    if (res.outbound?.kind === 'text') expect(res.outbound.body).toMatch(/SB-\d{8}-\d{5}/)
    expect(res.session.flowId).toBe('idle')
  })

  it('rejects a non-numeric cheque number', async () => {
    const s = { ...singleAccountSession(), flowState: 'await_cheque_num', activeAccountId: 'ACC001' }
    const res = await stopChequeFlow.step(s, m('abc'))
    expect(res.session.flowState).toBe('await_cheque_num')
  })
})
