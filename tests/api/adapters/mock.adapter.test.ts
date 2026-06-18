import { MockAdapter } from '../../../apps/api/src/adapters/cbs/mock/MockAdapter'
import type { Transaction } from '../../../apps/api/src/shared/types'

describe('MockAdapter', () => {
  const adapter = new MockAdapter()

  it('ping returns true', async () => {
    expect(await adapter.ping()).toBe(true)
  })

  it('getAccounts returns accounts for known customer', async () => {
    const accounts = await adapter.getAccounts('CUST001')
    expect(accounts.length).toBeGreaterThan(0)
    expect(accounts[0]).toMatchObject({
      customerId: 'CUST001',
      type: expect.stringMatching(/savings|current|fd|loan/),
      currency: expect.any(String),
      balance: expect.any(Number),
    })
  })

  it('getBalance returns balance for known account', async () => {
    const accounts = await adapter.getAccounts('CUST001')
    const balance = await adapter.getBalance(accounts[0].id)
    expect(balance.balance).toBeGreaterThanOrEqual(0)
    expect(balance.currency).toBeTruthy()
  })

  it('getBalance throws for unknown account', async () => {
    await expect(adapter.getBalance('UNKNOWN')).rejects.toThrow()
  })

  it('getStatement returns transactions in date range', async () => {
    const accounts = await adapter.getAccounts('CUST001')
    const txns = await adapter.getStatement({
      accountId: accounts[0].id,
      from: '2026-01-01',
      to: '2026-06-18',
    })
    expect(Array.isArray(txns)).toBe(true)
    txns.forEach((t: Transaction) => {
      expect(t).toMatchObject({
        id: expect.any(String),
        amount: expect.any(Number),
        type: expect.stringMatching(/credit|debit/),
      })
    })
  })
})
