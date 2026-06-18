import { db } from '../../db/pool'
import { logger } from '../../shared/logger'

interface AuditEntry {
  actorType: 'customer' | 'agent' | 'system'
  actorId?: string
  module: string
  operation: string
  resourceId?: string
  status: 'success' | 'failure'
  metadata?: Record<string, unknown>
}

export const audit = {
  async log(entry: AuditEntry): Promise<void> {
    try {
      await db.query(
        `INSERT INTO audit_log (actor_type, actor_id, module, operation, resource_id, status, metadata)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [
          entry.actorType,
          entry.actorId ?? null,
          entry.module,
          entry.operation,
          entry.resourceId ?? null,
          entry.status,
          entry.metadata ? JSON.stringify(entry.metadata) : null,
        ],
      )
    } catch (err) {
      // Audit failure must never break the main operation
      logger.error('Audit log write failed', { error: String(err) })
    }
  },
}
