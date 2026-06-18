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

describe('POST /api/v1/auth/otp/send', () => {
  it('returns 200 for a valid mobile number', async () => {
    const res = await request
      .post('/api/v1/auth/otp/send')
      .send({ mobile: '9999999999' })
    expect(res.status).toBe(200)
    expect(res.body).toMatchObject({ message: expect.any(String) })
  })

  it('returns 400 if mobile is missing', async () => {
    const res = await request.post('/api/v1/auth/otp/send').send({})
    expect(res.status).toBe(400)
  })
})

describe('POST /api/v1/auth/otp/verify', () => {
  it('returns 400 for wrong OTP', async () => {
    await request.post('/api/v1/auth/otp/send').send({ mobile: '9999999999' })
    const res = await request
      .post('/api/v1/auth/otp/verify')
      .send({ mobile: '9999999999', otp: '000000' })
    expect(res.status).toBe(400)
  })
})

describe('authMiddleware', () => {
  it('returns 401 on protected route without token', async () => {
    const res = await request.get('/api/v1/accounts')
    expect(res.status).toBe(401)
  })
})
