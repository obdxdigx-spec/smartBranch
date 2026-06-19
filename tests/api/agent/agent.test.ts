const agents: any[] = []
const apps: Record<string, any> = {
  'app-1': { id: 'app-1', applicant_mobile: '911', product_type: 'current', kyc_tier: 1, status: 'under_review', personal_details: {}, cbs_account_number: null, rejection_reason: null, customer_id: null, assigned_agent_id: null, ml_summary: null, channel: 'api', created_at: '2026-06-19T00:00:00Z' },
}
jest.mock('../../../apps/api/src/db/pool', () => ({
  db: {
    query: jest.fn(async (sql: string, params: any[]) => {
      if (/INSERT INTO agents/i.test(sql)) { agents.push({ id: 'agent-1', username: params[0], password_hash: params[1], role: 'agent' }); return { rows: [] } }
      if (/SELECT id FROM agents WHERE username/i.test(sql)) { const a = agents.find(x => x.username === params[0]); return { rows: a ? [{ id: a.id }] : [] } }
      if (/SELECT id, password_hash, role FROM agents/i.test(sql)) { const a = agents.find(x => x.username === params[0]); return { rows: a ? [a] : [] } }
      if (/SELECT \* FROM applications WHERE status = 'under_review'/i.test(sql)) return { rows: Object.values(apps).filter((a: any) => a.status === 'under_review') }
      if (/SELECT \* FROM applications WHERE id/i.test(sql)) return { rows: apps[params[0]] ? [apps[params[0]]] : [] }
      if (/UPDATE applications SET status = 'approved'/i.test(sql)) { apps[params[0]].status = 'approved'; apps[params[0]].cbs_account_number = params[1]; return { rows: [] } }
      if (/UPDATE applications SET status = 'rejected'/i.test(sql)) { apps[params[0]].status = 'rejected'; apps[params[0]].rejection_reason = params[1]; return { rows: [] } }
      return { rows: [] }
    }),
  },
}))
jest.mock('../../../apps/api/src/modules/kyc/documents.service', () => ({
  documentsService: { listForApplication: jest.fn(async () => []), fetch: jest.fn(async () => null) },
}))

import supertest from 'supertest'
import jwt from 'jsonwebtoken'
import { createApp } from '../../../apps/api/src/app'
import { agentAuth } from '../../../apps/api/src/modules/agent/agent.auth'
const request = supertest(createApp())

beforeAll(async () => { await agentAuth.ensureSeedAgent() })

async function token(): Promise<string> {
  const res = await request.post('/api/v1/agent/auth/login').send({ username: 'demo-agent', password: 'demo-agent-pass' })
  return res.body.token
}

describe('Agent module', () => {
  it('rejects login with a bad password', async () => {
    const res = await request.post('/api/v1/agent/auth/login').send({ username: 'demo-agent', password: 'wrong' })
    expect(res.status).toBe(401)
  })

  it('issues a token on valid login and lists the review queue', async () => {
    const t = await token()
    expect(t).toBeTruthy()
    const queue = await request.get('/api/v1/agent/kyc/queue').set('Authorization', `Bearer ${t}`)
    expect(queue.status).toBe(200)
    expect(queue.body.length).toBeGreaterThan(0)
  })

  it('rejects the queue without an agent token', async () => {
    const res = await request.get('/api/v1/agent/kyc/queue')
    expect(res.status).toBe(401)
  })

  it('approves an application and creates a CBS account', async () => {
    const t = await token()
    const res = await request.post('/api/v1/agent/kyc/app-1/approve').set('Authorization', `Bearer ${t}`)
    expect(res.status).toBe(200)
    expect(res.body.cbsAccountNumber).toMatch(/^ACC/)
  })

  it('requires a reason to reject', async () => {
    const t = await token()
    const res = await request.post('/api/v1/agent/kyc/app-1/reject').set('Authorization', `Bearer ${t}`).send({})
    expect(res.status).toBe(400)
  })

  it('rejects a JWT with a non-agent role (cross-role boundary)', async () => {
    const customerToken = jwt.sign({ agentId: 'x', role: 'customer' }, process.env.JWT_SECRET as string, { expiresIn: '1h' })
    const res = await request.get('/api/v1/agent/kyc/queue').set('Authorization', `Bearer ${customerToken}`)
    expect(res.status).toBe(403)
  })
})
