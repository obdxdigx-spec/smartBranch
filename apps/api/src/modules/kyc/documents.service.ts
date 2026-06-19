import { db } from '../../db/pool'
import { encryptBuffer, decryptBuffer } from '../../shared/crypto'
import { DocType, KycDocument } from './kyc.types'

export const documentsService = {
  async store(applicationId: string, docType: DocType, mimeType: string, bytes: Buffer): Promise<{ id: string }> {
    const { ciphertext, iv, authTag } = encryptBuffer(bytes)
    const result = await db.query(
      `INSERT INTO kyc_documents (application_id, doc_type, ciphertext, iv, auth_tag, mime_type)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [applicationId, docType, ciphertext, iv, authTag, mimeType],
    )
    return { id: result.rows[0].id }
  },

  async fetch(docId: string): Promise<{ bytes: Buffer; mimeType: string; docType: string } | null> {
    const result = await db.query(
      `SELECT id, doc_type, ciphertext, iv, auth_tag, mime_type FROM kyc_documents WHERE id = $1`,
      [docId],
    )
    const row = result.rows[0]
    if (!row) return null
    const bytes = decryptBuffer(row.ciphertext, row.iv, row.auth_tag)
    return { bytes, mimeType: row.mime_type, docType: row.doc_type }
  },

  async listForApplication(applicationId: string): Promise<KycDocument[]> {
    const result = await db.query(
      `SELECT id, application_id, doc_type, mime_type, ocr_result, confidence, verify_status
       FROM kyc_documents WHERE application_id = $1 ORDER BY created_at ASC`,
      [applicationId],
    )
    return result.rows.map((r: any) => ({
      id: r.id,
      applicationId: r.application_id,
      docType: r.doc_type,
      mimeType: r.mime_type,
      ocrResult: r.ocr_result,
      confidence: r.confidence !== null ? Number(r.confidence) : null,
      verifyStatus: r.verify_status,
    }))
  },
}
