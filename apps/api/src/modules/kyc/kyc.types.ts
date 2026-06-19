import { OcrFields } from '../../adapters/ml/MLClient'

export type ApplicationStatus = 'draft' | 'submitted' | 'under_review' | 'approved' | 'rejected'
export type KycTier = 1 | 2
export type DocType = 'aadhaar' | 'pan' | 'passport' | 'dl' | 'utility_bill' | 'selfie'

export interface OcrResult {
  fields: OcrFields
  confidence: number
}

export interface Application {
  id: string
  applicantMobile: string
  customerId: string | null
  productType: string
  status: ApplicationStatus
  kycTier: KycTier
  personalDetails: Record<string, unknown>
  assignedAgentId: string | null
  cbsAccountNumber: string | null
  mlSummary: Record<string, unknown> | null
  rejectionReason: string | null
  channel: 'whatsapp' | 'api'
  createdAt: string
}

export interface KycDocument {
  id: string
  applicationId: string
  docType: DocType
  mimeType: string
  ocrResult: OcrResult | null
  confidence: number | null
  verifyStatus: 'pending' | 'verified' | 'mismatch' | 'unclear'
}
