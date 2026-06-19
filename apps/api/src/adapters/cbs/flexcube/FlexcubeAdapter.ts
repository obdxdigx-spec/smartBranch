import { CBSAdapter, BalanceResult, FDSummary, LoanSummary, OpenAccountRequest } from '../CBSAdapter'
import { Account, Transaction, StatementRequest } from '../../../shared/types'
import { FlexcubeWebServiceClient } from './FlexcubeWebServiceClient'
import { FlexcubeDBReader } from './FlexcubeDBReader'
import { config } from '../../../config'
import { Errors } from '../../../shared/errors'
import { logger } from '../../../shared/logger'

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
    throw Errors.cbsUnavailable()
  }

  async getAccounts(customerId: string): Promise<Account[]> {
    return this.db.getAccounts(customerId)
  }

  async getAccountDetails(accountId: string): Promise<Account> {
    // TODO Phase 2: implement direct account lookup by ID
    const accounts = await this.getAccounts('')
    const found = accounts.find(a => a.id === accountId)
    if (!found) throw Errors.accountNotFound(accountId)
    return found
  }

  async getCustomerByMobile(_mobile: string): Promise<string | null> {
    // TODO Phase 2: implement mobile-to-customer lookup via FLEXCUBE host
    logger.warn('getCustomerByMobile not implemented in FlexcubeAdapter — returning null, auth will produce 401')
    return null
  }

  async getFDSummary(accountId: string): Promise<FDSummary[]> {
    return this.db.getFDSummary(accountId)
  }

  async getLoanSummary(accountId: string): Promise<LoanSummary> {
    return this.db.getLoanSummary(accountId)
  }

  async openAccount(req: OpenAccountRequest): Promise<{ accountNumber: string }> {
    // FLEXCUBE account creation goes through the web service (write path).
    // Wired against the live WS in a later phase; not exercised in Phase 3 (mock mode).
    throw new Error('FlexcubeAdapter.openAccount not implemented in Phase 3')
  }
}
