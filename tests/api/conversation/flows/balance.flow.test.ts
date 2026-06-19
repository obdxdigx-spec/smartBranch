jest.mock('redis', () => {
  const store: Record<string, string> = {}
  const client = {
    connect: jest.fn().mockResolvedValue(undefined),
    get: jest.fn(async (k: string) => store[k] ?? null),
    set: jest.fn(async (k: string, v: string) => { store[k] = v; return 'OK' }),
    del: jest.fn(async (k: string) => { delete store[k]; return 1 }),
    ttl: jest.fn(async () => 60), incr: jest.fn(async () => 1), expire: jest.fn().mockResolvedValue(1),
  }
  return { createClient: jest.fn(() => client) }
})
jest.mock('../../../../apps/api/src/db/pool', () => ({ db: { query: jest.fn().mockResolvedValue({ rows: [] }) } }))

import { balanceFlow } from '../../../../apps/api/src/modules/conversation/flows/balance.flow'
import { ConversationSession } from '../../../../apps/api/src/modules/conversation/types'

function authedSession(): ConversationSession {
  return {
    mobile: '919999999999', customerId: 'CUST001', jwtToken: 'token',
    accounts: [
      { id: 'ACC001', customerId: 'CUST001', type: 'savings', currency: 'INR', balance: 125000.5, availableBalance: 120000.5, status: 'active', productName: 'Savings' },
      { id: 'ACC002', customerId: 'CUST001', type: 'fd', currency: 'INR', balance: 500000, availableBalance: 0, status: 'active', productName: 'FD' },
    ],
    flowId: 'balance', flowState: 'start', flowData: {},
  }
}

describe('balanceFlow', () => {
  it('asks for account selection when the customer has multiple accounts', async () => {
    const res = await balanceFlow.step(authedSession(), { from: '91', messageId: 'm', type: 'text', text: '', timestamp: 0 })
    expect(res.outbound?.kind).toBe('list')
    expect(res.session.flowState).toBe('await_account')
  })

  it('returns the balance after the account is selected', async () => {
    const s = { ...authedSession(), flowState: 'await_account' }
    const res = await balanceFlow.step(s, { from: '91', messageId: 'm', type: 'list_reply', listId: 'acct:ACC001', timestamp: 0 })
    expect(res.outbound?.kind).toBe('text')
    if (res.outbound?.kind === 'text') expect(res.outbound.body).toMatch(/Balance/)
    expect(res.session.flowId).toBe('idle')
  })

  it('re-prompts when an invalid account is selected', async () => {
    const s = { ...authedSession(), flowState: 'await_account' }
    const res = await balanceFlow.step(s, { from: '91', messageId: 'm', type: 'list_reply', listId: 'acct:NOPE', timestamp: 0 })
    expect(res.outbound?.kind).toBe('list')
  })
})
