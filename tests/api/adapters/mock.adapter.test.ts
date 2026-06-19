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

  it('getFDSummary returns FDs for ACC001', async () => {
    const fds = await adapter.getFDSummary('ACC001')
    expect(fds.length).toBeGreaterThan(0)
    expect(fds[0]).toMatchObject({
      fdNumber: expect.any(String),
      principalAmount: expect.any(Number),
      interestRate: expect.any(Number),
      maturityDate: expect.any(String),
      maturityAmount: expect.any(Number),
      currency: expect.any(String),
    })
  })

  it('getFDSummary returns empty array for account with no FDs', async () => {
    const fds = await adapter.getFDSummary('ACC002')
    expect(fds).toEqual([])
  })

  it('getLoanSummary returns loan for ACC001', async () => {
    const loan = await adapter.getLoanSummary('ACC001')
    expect(loan).toMatchObject({
      loanNumber: expect.any(String),
      outstandingBalance: expect.any(Number),
      emiAmount: expect.any(Number),
      nextDueDate: expect.any(String),
      currency: expect.any(String),
    })
  })

  it('getLoanSummary throws for account with no loan', async () => {
    await expect(adapter.getLoanSummary('ACC002')).rejects.toThrow()
  })

  it('openAccount returns a new account number', async () => {
    const res = await adapter.openAccount({ applicantMobile: '919999999999', productType: 'savings', personalDetails: { name: 'A' } })
    expect(res.accountNumber).toMatch(/^ACC/)
  })

  it('openAccount returns a distinct number each call', async () => {
    const a = await adapter.openAccount({ applicantMobile: '1', productType: 'savings', personalDetails: {} })
    const b = await adapter.openAccount({ applicantMobile: '2', productType: 'savings', personalDetails: {} })
    expect(a.accountNumber).not.toEqual(b.accountNumber)
  })
})
