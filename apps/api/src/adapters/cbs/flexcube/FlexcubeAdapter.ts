import { CBSAdapter, BalanceResult } from '../CBSAdapter'
import { Account, Transaction, StatementRequest } from '../../../shared/types'
import { FlexcubeWebServiceClient } from './FlexcubeWebServiceClient'
import { FlexcubeDBReader } from './FlexcubeDBReader'
import { config } from '../../../config'

export class FlexcubeAdapter implements CBSAdapter {
  private ws: FlexcubeWebServiceClient
  private db: FlexcubeDBReader
  private readMode: 'db' | 'webservice'

  constructor(cfg = config.cbs.flexcube) {
    this.ws = new FlexcubeWebServiceClient()
    this.db = new FlexcubeDBReader()
    this.readMode = cfg.readMode
  }

  async init(): Promise<void> {
    if (this.readMode === 'db') await this.db.init()
  }

  async ping(): Promise<boolean> {
    return this.ws.ping()
  }

  async getBalance(accountId: string): Promise<BalanceResult> {
    if (this.readMode === 'db') return this.db.getBalance(accountId)
    return this.ws.getBalance(accountId)
  }

  async getStatement(req: StatementRequest): Promise<Transaction[]> {
    if (this.readMode === 'db') return this.db.getStatement(req)
    // Web service statement fetch — not implemented in Phase 1
    throw new Error('Statement via web service not implemented in Phase 1')
  }

  async getAccounts(customerId: string): Promise<Account[]> {
    return this.db.getAccounts(customerId)
  }

  async getAccountDetails(accountId: string): Promise<Account> {
    const accounts = await this.getAccounts('')
    const found = accounts.find(a => a.id === accountId)
    if (!found) throw new Error(`Account ${accountId} not found`)
    return found
  }

  async getCustomerByMobile(_mobile: string): Promise<string | null> {
    throw new Error('getCustomerByMobile not implemented in FlexcubeAdapter — requires host integration')
  }
}
