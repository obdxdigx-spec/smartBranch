import { createAdapter } from '../../adapters/cbs/adapter.factory'
import { Errors, AppError } from '../../shared/errors'
import { Account, StatementRequest } from '../../shared/types'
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
    let accounts: Account[]
    try {
      accounts = await adapter.getAccounts(customerId)
    } catch {
      await audit.log({ actorType: 'customer', actorId: customerId, module: 'banking', operation: 'get_balance', resourceId: accountId, status: 'failure' })
      throw Errors.cbsUnavailable()
    }
    const owned = accounts.find(a => a.id === accountId)
    if (!owned) {
      await audit.log({ actorType: 'customer', actorId: customerId, module: 'banking',
        operation: 'get_balance', resourceId: accountId, status: 'failure',
        metadata: { reason: 'ownership_check_failed' } })
      throw Errors.accountNotFound(accountId)
    }
    try {
      const result = await adapter.getBalance(accountId)
      await audit.log({ actorType: 'customer', actorId: customerId, module: 'banking', operation: 'get_balance', resourceId: accountId, status: 'success' })
      return result
    } catch {
      await audit.log({ actorType: 'customer', actorId: customerId, module: 'banking', operation: 'get_balance', resourceId: accountId, status: 'failure' })
      throw Errors.cbsUnavailable()
    }
  },

  async getStatement(customerId: string, req: StatementRequest) {
    let accounts: Account[]
    try {
      accounts = await adapter.getAccounts(customerId)
    } catch {
      await audit.log({ actorType: 'customer', actorId: customerId, module: 'banking', operation: 'get_statement', resourceId: req.accountId, status: 'failure' })
      throw Errors.cbsUnavailable()
    }
    const owned = accounts.find(a => a.id === req.accountId)
    if (!owned) {
      await audit.log({ actorType: 'customer', actorId: customerId, module: 'banking',
        operation: 'get_statement', resourceId: req.accountId, status: 'failure',
        metadata: { reason: 'ownership_check_failed' } })
      throw Errors.accountNotFound(req.accountId)
    }
    try {
      const txns = await adapter.getStatement(req)
      await audit.log({ actorType: 'customer', actorId: customerId, module: 'banking', operation: 'get_statement', resourceId: req.accountId, status: 'success' })
      return txns
    } catch {
      await audit.log({ actorType: 'customer', actorId: customerId, module: 'banking', operation: 'get_statement', resourceId: req.accountId, status: 'failure' })
      throw Errors.cbsUnavailable()
    }
  },

  async getFDSummary(customerId: string, accountId: string) {
    const accounts = await adapter.getAccounts(customerId)
    if (!accounts.find(a => a.id === accountId)) throw Errors.accountNotFound(accountId)
    try {
      const fds = await adapter.getFDSummary(accountId)
      await audit.log({ actorType: 'customer', actorId: customerId, module: 'banking', operation: 'get_fd', resourceId: accountId, status: 'success' })
      return fds
    } catch (err) {
      if (err instanceof AppError) throw err
      await audit.log({ actorType: 'customer', actorId: customerId, module: 'banking', operation: 'get_fd', resourceId: accountId, status: 'failure' })
      throw Errors.cbsUnavailable()
    }
  },

  async getLoanSummary(customerId: string, accountId: string) {
    const accounts = await adapter.getAccounts(customerId)
    if (!accounts.find(a => a.id === accountId)) throw Errors.accountNotFound(accountId)
    try {
      const loan = await adapter.getLoanSummary(accountId)
      await audit.log({ actorType: 'customer', actorId: customerId, module: 'banking', operation: 'get_loan', resourceId: accountId, status: 'success' })
      return loan
    } catch (err) {
      if (err instanceof AppError) throw err
      await audit.log({ actorType: 'customer', actorId: customerId, module: 'banking', operation: 'get_loan', resourceId: accountId, status: 'failure' })
      throw Errors.cbsUnavailable()
    }
  },

  async getAccountDetails(customerId: string, accountId: string) {
    const accounts = await adapter.getAccounts(customerId)
    if (!accounts.find(a => a.id === accountId)) throw Errors.accountNotFound(accountId)
    return adapter.getAccountDetails(accountId)
  },
}
