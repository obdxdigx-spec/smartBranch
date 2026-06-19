// Mock node-redis (shared store across otp + session clients) and the PG pool.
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
  return { createClient: jest.fn(() => client), __store: store, __client: client }
})
jest.mock('../../../apps/api/src/db/pool', () => ({ db: { query: jest.fn().mockResolvedValue({ rows: [] }) } }))

import { conversationEngine } from '../../../apps/api/src/modules/conversation/conversation.engine'
import { sessionService } from '../../../apps/api/src/modules/conversation/session.service'
import { registerFlow } from '../../../apps/api/src/modules/conversation/flow.router'
const redis = require('redis')

const MOBILE = '919999999999'

// Register a test-local stand-in for 'balance' flow (Task 7 not yet implemented).
// This proves auth-gate → OTP → resume-into-pending-flow without depending on Task 7.
beforeAll(() => {
  registerFlow({
    id: 'balance',
    requiresAuth: true,
    async step(session) {
      return {
        session: { ...session, flowId: 'idle', flowState: 'menu' },
        outbound: { kind: 'list', header: 'Select Account', body: 'x', button: 'Accounts', sections: [] },
      }
    },
  })
})

function text(body: string) {
  return { from: MOBILE, messageId: 'm', type: 'text' as const, text: body, timestamp: 1 }
}
function listReply(id: string) {
  return { from: MOBILE, messageId: 'm', type: 'list_reply' as const, listId: id, timestamp: 1 }
}

beforeEach(async () => {
  for (const k of Object.keys(redis.__store)) delete redis.__store[k]
  await sessionService.clear(MOBILE)
})

describe('conversationEngine.handle', () => {
  it('shows the main menu for an unrecognized greeting', async () => {
    const out = await conversationEngine.handle(text('hi'))
    expect(out.kind).toBe('list')
  })

  it('gates an unauthenticated banking flow behind OTP', async () => {
    const out = await conversationEngine.handle(listReply('menu_balance'))
    expect(out.kind).toBe('text')
    if (out.kind === 'text') expect(out.body).toMatch(/OTP/i)
  })

  it('resumes the pending flow after a successful OTP', async () => {
    await conversationEngine.handle(listReply('menu_balance'))   // → auth gate, OTP generated
    const otp = redis.__store[`otp:${MOBILE}`]                   // read generated OTP from the mock store
    expect(otp).toBeTruthy()
    const out = await conversationEngine.handle(text(otp))
    // Stand-in balance flow returns a list (account selection)
    expect(out.kind).toBe('list')
  })

  it('persists the session (TTL refresh) on every turn', async () => {
    await conversationEngine.handle(text('hi'))
    const saved = await sessionService.get(MOBILE)
    expect(saved).not.toBeNull()
    expect(redis.__client.set).toHaveBeenCalledWith(`conv:${MOBILE}`, expect.any(String), { EX: 1800 })
  })

  it('reset clears pendingFlowId and returns to idle', async () => {
    await conversationEngine.handle(listReply('menu_balance'))  // → auth gate, sets pendingFlowId='balance'
    await conversationEngine.handle(text('0'))                  // reset command
    const session = await sessionService.get(MOBILE)
    expect(session).not.toBeNull()
    expect(session!.pendingFlowId).toBeUndefined()
    expect(session!.flowId).toBe('idle')
  })

  it('returns a text message (not silence) and resets to idle when OTP is locked out', async () => {
    redis.__store[`otp_lock:${MOBILE}`] = '1'
    const out = await conversationEngine.handle(listReply('menu_balance'))
    expect(out.kind).toBe('text')
    const session = await sessionService.get(MOBILE)
    expect(session).not.toBeNull()
    expect(session!.flowId).toBe('idle')
  })
})
