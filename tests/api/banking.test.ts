import supertest from 'supertest'
import { createApp } from '../../apps/api/src/app'

// Mock redis so tests don't need a real Redis instance
jest.mock('redis', () => {
  const store: Record<string, { value: string; ttl?: number }> = {}

  const client = {
    connect: jest.fn().mockResolvedValue(undefined),
    get: jest.fn(async (key: string) => store[key]?.value ?? null),
    set: jest.fn(async (key: string, value: string) => { store[key] = { value }; return 'OK' }),
    del: jest.fn(async (key: string) => { delete store[key]; return 1 }),
    ttl: jest.fn(async (_key: string) => 60),
    incr: jest.fn(async (key: string) => {
      const current = parseInt(store[key]?.value ?? '0', 10)
      const next = current + 1
      store[key] = { value: String(next) }
      return next
    }),
    expire: jest.fn().mockResolvedValue(1),
  }

  return {
    createClient: jest.fn(() => client),
    __store: store,
    __client: client,
  }
})

// Mock db pool so audit.service doesn't fail
jest.mock('../../apps/api/src/db/pool', () => ({
  db: {
    query: jest.fn().mockResolvedValue({ rows: [] }),
  },
}))

const app = createApp()
const request = supertest(app)

let token: string
let accountId: string

beforeAll(async () => {
  // Get a valid token via OTP flow (mock OTP visible in dev logs)
  await request.post('/api/v1/auth/otp/send').send({ mobile: '9999999999' })
  // MockAdapter generates OTP — in tests we bypass by directly calling authService
  const { authService } = await import('../../apps/api/src/modules/auth/auth.service')
  token = authService.issueToken('CUST001', 'test-session')
})

describe('GET /api/v1/accounts', () => {
  it('returns accounts for authenticated customer', async () => {
    const res = await request
      .get('/api/v1/accounts')
      .set('Authorization', `Bearer ${token}`)
    expect(res.status).toBe(200)
    expect(Array.isArray(res.body)).toBe(true)
    expect(res.body.length).toBeGreaterThan(0)
    accountId = res.body[0].id
  })

  it('returns 401 without token', async () => {
    const res = await request.get('/api/v1/accounts')
    expect(res.status).toBe(401)
  })
})

describe('GET /api/v1/accounts/:id/balance', () => {
  it('returns balance for owned account', async () => {
    const res = await request
      .get(`/api/v1/accounts/${accountId}/balance`)
      .set('Authorization', `Bearer ${token}`)
    expect(res.status).toBe(200)
    expect(res.body).toMatchObject({
      balance: expect.any(Number),
      availableBalance: expect.any(Number),
      currency: expect.any(String),
    })
  })

  it('returns 404 for account not owned by authenticated customer (IDOR check)', async () => {
    const res = await request
      .get('/api/v1/accounts/OTHER-CUSTOMER-ACC001/balance')
      .set('Authorization', `Bearer ${token}`)
    expect(res.status).toBe(404)
  })

  it('returns 401 for balance without token', async () => {
    const res = await request.get(`/api/v1/accounts/${accountId}/balance`)
    expect(res.status).toBe(401)
  })
})

describe('GET /api/v1/accounts/:id/statement', () => {
  it('returns transactions for valid date range', async () => {
    const res = await request
      .get(`/api/v1/accounts/${accountId}/statement?from=2026-01-01&to=2026-06-18`)
      .set('Authorization', `Bearer ${token}`)
    expect(res.status).toBe(200)
    expect(Array.isArray(res.body)).toBe(true)
  })

  it('returns 400 if date params missing', async () => {
    const res = await request
      .get(`/api/v1/accounts/${accountId}/statement`)
      .set('Authorization', `Bearer ${token}`)
    expect(res.status).toBe(400)
  })

  it('returns 401 for statement without token', async () => {
    const res = await request.get(`/api/v1/accounts/${accountId}/statement?from=2026-01-01&to=2026-06-18`)
    expect(res.status).toBe(401)
  })
})

describe('GET /api/v1/accounts/:id/fd', () => {
  it('returns FD summaries for an owned account', async () => {
    const res = await request.get('/api/v1/accounts/ACC001/fd').set('Authorization', `Bearer ${token}`)
    expect(res.status).toBe(200)
    expect(Array.isArray(res.body)).toBe(true)
  })

  it('returns 401 for fd without token', async () => {
    const res = await request.get('/api/v1/accounts/ACC001/fd')
    expect(res.status).toBe(401)
  })
})

describe('GET /api/v1/accounts/:id/loan', () => {
  it('returns the loan summary for an owned account', async () => {
    const res = await request.get('/api/v1/accounts/ACC001/loan').set('Authorization', `Bearer ${token}`)
    expect(res.status).toBe(200)
    expect(res.body).toMatchObject({ loanNumber: expect.any(String), emiAmount: expect.any(Number) })
  })

  it('returns 401 for loan without token', async () => {
    const res = await request.get('/api/v1/accounts/ACC001/loan')
    expect(res.status).toBe(401)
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
