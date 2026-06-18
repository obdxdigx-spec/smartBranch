import oracledb from 'oracledb'
import { readFileSync } from 'fs'
import { join } from 'path'
import { config } from '../../../config'
import { Account, Transaction, StatementRequest } from '../../../shared/types'
import { BalanceResult } from '../CBSAdapter'
import { Errors } from '../../../shared/errors'
import { logger } from '../../../shared/logger'

const SQL = {
  balance: readFileSync(join(__dirname, 'queries/getBalance.sql'), 'utf8'),
  statement: readFileSync(join(__dirname, 'queries/getStatement.sql'), 'utf8'),
}

export class FlexcubeDBReader {
  private pool: oracledb.Pool | null = null

  async init(): Promise<void> {
    const { host, port, service, username, password, poolSize } = config.cbs.flexcube.db
    this.pool = await oracledb.createPool({
      connectString: `${host}:${port}/${service}`,
      user: username,
      password,
      poolMax: poolSize,
      poolMin: 1,
    })
  }

  private async getConnection(): Promise<oracledb.Connection> {
    if (!this.pool) throw Errors.cbsUnavailable()
    return this.pool.getConnection()
  }

  async getBalance(accountId: string): Promise<BalanceResult> {
    const conn = await this.getConnection()
    try {
      const result = await conn.execute(SQL.balance, { accountId }, { outFormat: oracledb.OUT_FORMAT_OBJECT })
      const rows = result.rows as any[]
      if (!rows?.length) throw Errors.accountNotFound(accountId)
      const row = rows[0]
      return { balance: row.CURRENT_BALANCE, availableBalance: row.AVAILABLE_BALANCE, currency: row.CURRENCY }
    } finally {
      await conn.close()
    }
  }

  async getStatement(req: StatementRequest): Promise<Transaction[]> {
    const conn = await this.getConnection()
    try {
      const result = await conn.execute(
        SQL.statement,
        { accountId: req.accountId, fromDate: req.from, toDate: req.to },
        { outFormat: oracledb.OUT_FORMAT_OBJECT },
      )
      const rows = result.rows as any[] ?? []
      return rows.map(r => ({
        id: String(r.TXN_ID),
        date: r.TXN_DATE,
        description: r.DESCRIPTION,
        amount: r.AMOUNT,
        type: r.TXN_TYPE as 'credit' | 'debit',
        balance: r.BALANCE,
        reference: String(r.REFERENCE),
      }))
    } finally {
      await conn.close()
    }
  }

  async getAccounts(customerId: string): Promise<Account[]> {
    // Simplified — full implementation queries STTM_ACCOUNT by customer ID
    logger.info('FlexcubeDBReader.getAccounts', { customerId })
    return []
  }
}
