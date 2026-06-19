import { Account, Transaction, StatementRequest } from '../../shared/types'

export interface BalanceResult {
  balance: number
  availableBalance: number
  currency: string
}

export interface FDSummary {
  fdNumber: string
  principalAmount: number
  interestRate: number
  maturityDate: string   // ISO date string
  maturityAmount: number
  currency: string
}

export interface LoanSummary {
  loanNumber: string
  outstandingBalance: number
  emiAmount: number
  nextDueDate: string    // ISO date string
  currency: string
}

export interface OpenAccountRequest {
  applicantMobile: string
  productType: string
  personalDetails: Record<string, unknown>
}

export interface CBSAdapter {
  ping(): Promise<boolean>
  getAccounts(customerId: string): Promise<Account[]>
  getBalance(accountId: string): Promise<BalanceResult>
  getStatement(req: StatementRequest): Promise<Transaction[]>
  getAccountDetails(accountId: string): Promise<Account>
  getCustomerByMobile(mobile: string): Promise<string | null>
  getFDSummary(accountId: string): Promise<FDSummary[]>
  getLoanSummary(accountId: string): Promise<LoanSummary>
  openAccount(req: OpenAccountRequest): Promise<{ accountNumber: string }>
}
