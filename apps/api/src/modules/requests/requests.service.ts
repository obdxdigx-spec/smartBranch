import { createClient } from 'redis'
import { config } from '../../config'
import { db } from '../../db/pool'
import { createAdapter } from '../../adapters/cbs/adapter.factory'
import { audit } from '../audit/audit.service'
import { Errors, AppError } from '../../shared/errors'
import { logger } from '../../shared/logger'

export type OperationType = 'withdrawal' | 'chequebook' | 'dd' | 'stop_cheque'
const KNOWN_TYPES: OperationType[] = ['withdrawal', 'chequebook', 'dd', 'stop_cheque']

export interface ServiceRequest {
  id: string
  referenceNumber: string
  customerId: string
  accountId: string
  operationType: string
  status: string
  requestData: Record<string, unknown>
  channel: string
  createdAt: string
}

const REF_SEQ_TTL = 48 * 60 * 60   // 48 hours

const redis = createClient({ url: config.redis.url })
redis.connect().catch(err => logger.error('Redis connect error (requests)', { error: String(err) }))

function todayStamp(): string {
  const now = new Date()
  const y = now.getUTCFullYear()
  const m = String(now.getUTCMonth() + 1).padStart(2, '0')
  const d = String(now.getUTCDate()).padStart(2, '0')
  return `${y}${m}${d}`
}

export const requestsService = {
  async generateRefNumber(): Promise<string> {
    const stamp = todayStamp()
    const key = `ref_seq:${stamp}`
    const seq = await redis.incr(key)
    if (seq === 1) await redis.expire(key, REF_SEQ_TTL)
    return `SB-${stamp}-${String(seq).padStart(5, '0')}`
  },

  async createRequest(input: {
    customerId: string
    accountId: string
    operationType: OperationType
    data: Record<string, unknown>
    channel: 'whatsapp' | 'api' | 'tablet'
  }): Promise<{ referenceNumber: string; requestId: string }> {
    if (!KNOWN_TYPES.includes(input.operationType)) {
      throw new AppError(400, `Unknown operation type: ${input.operationType}`, 'VALIDATION_ERROR')
    }

    const accounts = await createAdapter().getAccounts(input.customerId)
    if (!accounts.some(a => a.id === input.accountId)) {
      throw Errors.accountNotFound(input.accountId)
    }

    const referenceNumber = await this.generateRefNumber()
    const result = await db.query(
      `INSERT INTO service_requests (reference_number, customer_id, account_id, operation_type, request_data, channel)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [referenceNumber, input.customerId, input.accountId, input.operationType, JSON.stringify(input.data), input.channel],
    )
    const requestId = result.rows[0].id as string

    await audit.log({
      actorType: 'customer', actorId: input.customerId, module: 'requests',
      operation: input.operationType, resourceId: referenceNumber, status: 'success',
    })

    return { referenceNumber, requestId }
  },

  async getRequest(customerId: string, requestId: string): Promise<ServiceRequest> {
    const result = await db.query(
      `SELECT id, reference_number, customer_id, account_id, operation_type, status, request_data, channel, created_at
       FROM service_requests WHERE id = $1`,
      [requestId],
    )
    const row = result.rows[0]
    // Collapse not-found → forbidden to prevent ID enumeration
    if (!row || row.customer_id !== customerId) throw Errors.forbidden()
    return {
      id: row.id,
      referenceNumber: row.reference_number,
      customerId: row.customer_id,
      accountId: row.account_id,
      operationType: row.operation_type,
      status: row.status,
      requestData: row.request_data,
      channel: row.channel,
      createdAt: typeof row.created_at === 'string' ? row.created_at : new Date(row.created_at).toISOString(),
    }
  },
}
