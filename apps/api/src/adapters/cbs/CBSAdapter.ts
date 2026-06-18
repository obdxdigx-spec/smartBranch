import { Account, Transaction, StatementRequest } from '../../shared/types'

export interface BalanceResult {
  balance: number
  availableBalance: number
  currency: string
}

export interface CBSAdapter {
  ping(): Promise<boolean>
  getAccounts(customerId: string): Promise<Account[]>
  getBalance(accountId: string): Promise<BalanceResult>
  getStatement(req: StatementRequest): Promise<Transaction[]>
  getAccountDetails(accountId: string): Promise<Account>
  getCustomerByMobile(mobile: string): Promise<string | null>
}
