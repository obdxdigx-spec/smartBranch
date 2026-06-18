import { CBSAdapter, BalanceResult } from '../CBSAdapter'
import { Account, Transaction, StatementRequest } from '../../../shared/types'

const ACCOUNTS: Account[] = [
  {
    id: 'ACC001',
    customerId: 'CUST001',
    type: 'savings',
    currency: 'INR',
    balance: 125000.50,
    availableBalance: 120000.50,
    status: 'active',
    productName: 'Regular Savings Account',
  },
  {
    id: 'ACC002',
    customerId: 'CUST001',
    type: 'fd',
    currency: 'INR',
    balance: 500000,
    availableBalance: 0,
    status: 'active',
    productName: 'Fixed Deposit',
  },
]

const MOBILE_TO_CUSTOMER: Record<string, string> = {
  '9999999999': 'CUST001',
}

export class MockAdapter implements CBSAdapter {
  async ping(): Promise<boolean> {
    return true
  }

  async getAccounts(customerId: string): Promise<Account[]> {
    return ACCOUNTS.filter(a => a.customerId === customerId)
  }

  async getBalance(accountId: string): Promise<BalanceResult> {
    const account = ACCOUNTS.find(a => a.id === accountId)
    if (!account) throw new Error(`Account ${accountId} not found`)
    return { balance: account.balance, availableBalance: account.availableBalance, currency: account.currency }
  }

  async getStatement(req: StatementRequest): Promise<Transaction[]> {
    const account = ACCOUNTS.find(a => a.id === req.accountId)
    if (!account) throw new Error(`Account ${req.accountId} not found`)
    return [
      { id: 'TXN001', date: req.from, description: 'NEFT Credit - JOHN DOE', amount: 10000, type: 'credit', balance: 125000.50, reference: 'NEFT20260101' },
      { id: 'TXN002', date: req.to, description: 'ATM Withdrawal', amount: 5000, type: 'debit', balance: 120000.50, reference: 'ATM20260615' },
    ]
  }

  async getAccountDetails(accountId: string): Promise<Account> {
    const account = ACCOUNTS.find(a => a.id === accountId)
    if (!account) throw new Error(`Account ${accountId} not found`)
    return account
  }

  // Used by auth module to look up customer from mobile number
  async getCustomerByMobile(mobile: string): Promise<string | null> {
    return MOBILE_TO_CUSTOMER[mobile] ?? null
  }
}
