import { db } from '../../db/pool'
import { config } from '../../config'
import { audit } from '../audit/audit.service'
import { documentsService } from './documents.service'
import { tierProcessor } from './tier.processor'
import { httpMLClient } from '../../adapters/ml/HttpMLClient'
import { createAdapter } from '../../adapters/cbs/adapter.factory'
import { MLClient } from '../../adapters/ml/MLClient'
import { CBSAdapter } from '../../adapters/cbs/CBSAdapter'
import { Application, ApplicationStatus, KycTier, DocType } from './kyc.types'
import { Errors } from '../../shared/errors'

function rowToApplication(r: any): Application {
  return {
    id: r.id, applicantMobile: r.applicant_mobile, customerId: r.customer_id, productType: r.product_type,
    status: r.status as ApplicationStatus, kycTier: r.kyc_tier as KycTier, personalDetails: r.personal_details ?? {},
    assignedAgentId: r.assigned_agent_id, cbsAccountNumber: r.cbs_account_number, mlSummary: r.ml_summary,
    rejectionReason: r.rejection_reason, channel: r.channel, createdAt: typeof r.created_at === 'string' ? r.created_at : new Date(r.created_at).toISOString(),
  }
}

function tierFor(productType: string): KycTier {
  return config.kyc.productTiers[productType] ?? 1
}

export const kycService = {
  async createApplication(input: { applicantMobile: string; productType: string; channel: 'whatsapp' | 'api' }): Promise<{ applicationId: string; kycTier: KycTier }> {
    const kycTier = tierFor(input.productType)
    const result = await db.query(
      `INSERT INTO applications (applicant_mobile, product_type, kyc_tier, channel) VALUES ($1, $2, $3, $4) RETURNING id`,
      [input.applicantMobile, input.productType, kycTier, input.channel],
    )
    return { applicationId: result.rows[0].id, kycTier }
  },

  async getApplicantMobile(applicationId: string): Promise<string | null> {
    const r = await db.query(`SELECT applicant_mobile FROM applications WHERE id = $1`, [applicationId])
    return r.rows[0]?.applicant_mobile ?? null
  },

  async getApplication(applicationId: string): Promise<Application | null> {
    const r = await db.query(`SELECT * FROM applications WHERE id = $1`, [applicationId])
    return r.rows[0] ? rowToApplication(r.rows[0]) : null
  },

  async updateDetails(applicationId: string, personalDetails: Record<string, unknown>): Promise<void> {
    await db.query(`UPDATE applications SET personal_details = $2, updated_at = NOW() WHERE id = $1`, [applicationId, JSON.stringify(personalDetails)])
  },

  async addDocument(applicationId: string, docType: DocType, mimeType: string, bytes: Buffer): Promise<{ docId: string }> {
    const { id } = await documentsService.store(applicationId, docType, mimeType, bytes)
    return { docId: id }
  },

  async submit(applicationId: string, deps?: { ml?: MLClient; adapter?: CBSAdapter }): Promise<{ status: ApplicationStatus; cbsAccountNumber?: string }> {
    const application = await this.getApplication(applicationId)
    if (!application) throw Errors.applicationNotFound(applicationId)
    await db.query(`UPDATE applications SET status = 'submitted', updated_at = NOW() WHERE id = $1`, [applicationId])

    const ml = deps?.ml ?? httpMLClient
    const adapter = deps?.adapter ?? createAdapter()
    const result = await tierProcessor.process({ ...application, status: 'submitted' }, { ml, adapter })

    await db.query(
      `UPDATE applications SET status = $2, ml_summary = $3, cbs_account_number = $4, updated_at = NOW() WHERE id = $1`,
      [applicationId, result.status, JSON.stringify(result.mlSummary), result.cbsAccountNumber ?? null],
    )
    await audit.log({ actorType: 'customer', actorId: application.applicantMobile, module: 'kyc', operation: 'submit', resourceId: applicationId, status: 'success', metadata: { decision: result.status } })
    return { status: result.status, cbsAccountNumber: result.cbsAccountNumber }
  },

  async getStatus(applicationId: string): Promise<{ status: ApplicationStatus; cbsAccountNumber: string | null; rejectionReason: string | null } | null> {
    const r = await db.query(`SELECT status, cbs_account_number, rejection_reason FROM applications WHERE id = $1`, [applicationId])
    const row = r.rows[0]
    if (!row) return null
    return { status: row.status, cbsAccountNumber: row.cbs_account_number, rejectionReason: row.rejection_reason }
  },

  async listQueue(): Promise<Application[]> {
    const r = await db.query(`SELECT * FROM applications WHERE status = 'under_review' ORDER BY created_at ASC`)
    return r.rows.map(rowToApplication)
  },

  async approve(applicationId: string, agentId: string, deps?: { adapter?: CBSAdapter }): Promise<{ cbsAccountNumber: string }> {
    const application = await this.getApplication(applicationId)
    if (!application) throw Errors.applicationNotFound(applicationId)
    const adapter = deps?.adapter ?? createAdapter()
    const { accountNumber } = await adapter.openAccount({
      applicantMobile: application.applicantMobile, productType: application.productType, personalDetails: application.personalDetails,
    })
    await db.query(
      `UPDATE applications SET status = 'approved', cbs_account_number = $2, assigned_agent_id = $3, updated_at = NOW() WHERE id = $1`,
      [applicationId, accountNumber, agentId],
    )
    await audit.log({ actorType: 'agent', actorId: agentId, module: 'kyc', operation: 'approve', resourceId: applicationId, status: 'success' })
    return { cbsAccountNumber: accountNumber }
  },

  async reject(applicationId: string, agentId: string, reason: string): Promise<void> {
    await db.query(
      `UPDATE applications SET status = 'rejected', rejection_reason = $2, assigned_agent_id = $3, updated_at = NOW() WHERE id = $1`,
      [applicationId, reason, agentId],
    )
    await audit.log({ actorType: 'agent', actorId: agentId, module: 'kyc', operation: 'reject', resourceId: applicationId, status: 'success' })
  },
}
