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

import { fullStatementFlow } from '../../../../apps/api/src/modules/conversation/flows/full-statement.flow'
import { ConversationSession } from '../../../../apps/api/src/modules/conversation/types'

function singleAccountSession(): ConversationSession {
  return {
    mobile: '919999999999', customerId: 'CUST001', jwtToken: 'token',
    accounts: [{ id: 'ACC001', customerId: 'CUST001', type: 'savings', currency: 'INR', balance: 1, availableBalance: 1, status: 'active', productName: 'Savings' }],
    flowId: 'full_statement', flowState: 'start', flowData: {},
  }
}
const m = (text: string, type: 'text' | 'list_reply' = 'text') => ({ from: '91', messageId: 'm', type, text, timestamp: 0 } as any)

describe('fullStatementFlow', () => {
  it('walks start → await_from → await_to → PDF document', async () => {
    let res = await fullStatementFlow.step(singleAccountSession(), m(''))
    expect(res.session.flowState).toBe('await_from')

    res = await fullStatementFlow.step(res.session, m('01/01/2026'))
    expect(res.session.flowState).toBe('await_to')

    res = await fullStatementFlow.step(res.session, m('31/01/2026'))
    expect(res.outbound?.kind).toBe('document')
    if (res.outbound?.kind === 'document') {
      expect(res.outbound.buffer.subarray(0, 5).toString('latin1')).toBe('%PDF-')
    }
    expect(res.session.flowId).toBe('idle')
  })

  it('rejects an invalid start date', async () => {
    const s = { ...singleAccountSession(), flowState: 'await_from' }
    const res = await fullStatementFlow.step(s, m('2026-01-01'))
    expect(res.outbound?.kind).toBe('text')
    expect(res.session.flowState).toBe('await_from')
  })

  it('rejects a range over 90 days', async () => {
    const s = { ...singleAccountSession(), flowState: 'await_to', flowData: { from: '2026-01-01' } }
    const res = await fullStatementFlow.step(s, m('30/06/2026'))
    expect(res.outbound?.kind).toBe('text')
    if (res.outbound?.kind === 'text') expect(res.outbound.body).toMatch(/90 days/)
    expect(res.session.flowState).toBe('await_to')
  })
})
