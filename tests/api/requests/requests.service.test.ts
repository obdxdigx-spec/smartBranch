// Mock node-redis (INCR-backed ref counter) and the PG pool before importing the service.
jest.mock('redis', () => {
  const store: Record<string, number> = {}
  const client = {
    connect: jest.fn().mockResolvedValue(undefined),
    incr: jest.fn(async (key: string) => { store[key] = (store[key] ?? 0) + 1; return store[key] }),
    expire: jest.fn().mockResolvedValue(1),
  }
  return { createClient: jest.fn(() => client), __client: client }
})

const inserted: any[] = []
jest.mock('../../../apps/api/src/db/pool', () => ({
  db: {
    query: jest.fn(async (sql: string, params: any[]) => {
      if (/INSERT INTO service_requests/i.test(sql)) {
        inserted.push(params)
        return { rows: [{ id: '11111111-1111-1111-1111-111111111111' }] }
      }
      if (/SELECT[\s\S]* FROM service_requests/i.test(sql)) {
        return {
          rows: [{
            id: '11111111-1111-1111-1111-111111111111',
            reference_number: 'SB-20260619-00001',
            customer_id: 'CUST001', account_id: 'ACC001',
            operation_type: 'withdrawal', status: 'pending',
            request_data: { amount: 5000 }, channel: 'whatsapp',
            created_at: '2026-06-19T00:00:00Z',
          }],
        }
      }
      return { rows: [] }
    }),
  },
}))

jest.mock('../../../apps/api/src/modules/audit/audit.service', () => ({
  audit: { log: jest.fn() },
}))

jest.mock('../../../apps/api/src/adapters/cbs/adapter.factory', () => ({
  createAdapter: () => ({
    getAccounts: jest.fn(async () => [{ id: 'ACC001' }, { id: 'ACC002' }]),
  }),
}))

import { requestsService } from '../../../apps/api/src/modules/requests/requests.service'
import { audit } from '../../../apps/api/src/modules/audit/audit.service'

describe('requestsService.generateRefNumber', () => {
  it('produces the SB-YYYYMMDD-XXXXX format with zero-padded counter', async () => {
    const ref = await requestsService.generateRefNumber()
    expect(ref).toMatch(/^SB-\d{8}-\d{5}$/)
  })

  it('increments the counter across calls', async () => {
    const a = await requestsService.generateRefNumber()
    const b = await requestsService.generateRefNumber()
    expect(a).not.toEqual(b)
  })
})

describe('requestsService.createRequest', () => {
  it('creates a request for an owned account and returns a reference number', async () => {
    const res = await requestsService.createRequest({
      customerId: 'CUST001', accountId: 'ACC001',
      operationType: 'withdrawal', data: { amount: 5000 }, channel: 'whatsapp',
    })
    expect(res.referenceNumber).toMatch(/^SB-\d{8}-\d{5}$/)
    expect(res.requestId).toBeTruthy()

    // Verify INSERT received the right values (excluding the generated ref number)
    expect(inserted[inserted.length - 1].slice(1)).toEqual([
      'CUST001', 'ACC001', 'withdrawal', JSON.stringify({ amount: 5000 }), 'whatsapp',
    ])

    // Verify audit.log was called with the correct metadata
    expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({
      module: 'requests', operation: 'withdrawal', status: 'success',
    }))
  })

  it('rejects when the account is not owned by the customer', async () => {
    await expect(requestsService.createRequest({
      customerId: 'CUST001', accountId: 'NOT_OWNED',
      operationType: 'withdrawal', data: {}, channel: 'whatsapp',
    })).rejects.toThrow()
  })

  it('rejects an unknown operation type', async () => {
    await expect(requestsService.createRequest({
      customerId: 'CUST001', accountId: 'ACC001',
      operationType: 'teleport' as any, data: {}, channel: 'whatsapp',
    })).rejects.toThrow()
  })
})

describe('requestsService.getRequest', () => {
  it('returns the request when customerId matches', async () => {
    const req = await requestsService.getRequest('CUST001', '11111111-1111-1111-1111-111111111111')
    expect(req.customerId).toBe('CUST001')
    expect(req.referenceNumber).toBe('SB-20260619-00001')
  })

  it('throws forbidden when customerId does not match the stored row', async () => {
    await expect(
      requestsService.getRequest('CUST999', '11111111-1111-1111-1111-111111111111'),
    ).rejects.toThrow()
  })
})
