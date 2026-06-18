import { createAdapter } from '../../adapters/cbs/adapter.factory'
import { Errors } from '../../shared/errors'
import { StatementRequest } from '../../shared/types'
import { audit } from '../audit/audit.service'

const adapter = createAdapter()

export const bankingService = {
  async getAccounts(customerId: string) {
    try {
      const accounts = await adapter.getAccounts(customerId)
      await audit.log({ actorType: 'customer', actorId: customerId, module: 'banking', operation: 'get_accounts', status: 'success' })
      return accounts
    } catch {
      await audit.log({ actorType: 'customer', actorId: customerId, module: 'banking', operation: 'get_accounts', status: 'failure' })
      throw Errors.cbsUnavailable()
    }
  },

  async getBalance(customerId: string, accountId: string) {
    const accounts = await adapter.getAccounts(customerId)
    const owned = accounts.find(a => a.id === accountId)
    if (!owned) throw Errors.accountNotFound(accountId)
    try {
      const result = await adapter.getBalance(accountId)
      await audit.log({ actorType: 'customer', actorId: customerId, module: 'banking', operation: 'get_balance', resourceId: accountId, status: 'success' })
      return result
    } catch {
      throw Errors.cbsUnavailable()
    }
  },

  async getStatement(customerId: string, req: StatementRequest) {
    const accounts = await adapter.getAccounts(customerId)
    const owned = accounts.find(a => a.id === req.accountId)
    if (!owned) throw Errors.accountNotFound(req.accountId)
    try {
      const txns = await adapter.getStatement(req)
      await audit.log({ actorType: 'customer', actorId: customerId, module: 'banking', operation: 'get_statement', resourceId: req.accountId, status: 'success' })
      return txns
    } catch {
      throw Errors.cbsUnavailable()
    }
  },
}
