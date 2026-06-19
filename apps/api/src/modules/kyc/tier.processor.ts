import { config } from '../../config'
import { MLClient } from '../../adapters/ml/MLClient'
import { CBSAdapter } from '../../adapters/cbs/CBSAdapter'
import { documentsService } from './documents.service'
import { Application } from './kyc.types'

export interface TierResult {
  status: 'approved' | 'under_review'
  cbsAccountNumber?: string
  mlSummary: Record<string, unknown>
}

export const tierProcessor = {
  async process(application: Application, deps: { ml: MLClient; adapter: CBSAdapter }): Promise<TierResult> {
    if (application.kycTier === 1) {
      return { status: 'under_review', mlSummary: { tier: 1, note: 'manual review required' } }
    }

    // Tier 2: load the ID document + selfie, run the ML checks.
    const docs = await documentsService.listForApplication(application.id)
    const selfieMeta = docs.find(d => d.docType === 'selfie')
    const idMeta = docs.find(d => d.docType !== 'selfie')
    if (!selfieMeta || !idMeta) {
      return { status: 'under_review', mlSummary: { tier: 2, note: 'missing ID document or selfie' } }
    }
    const idBytes = (await documentsService.fetch(idMeta.id))!.bytes
    const selfieBytes = (await documentsService.fetch(selfieMeta.id))!.bytes

    const [classify, ocr, faceMatch, liveness, fraud] = await Promise.all([
      deps.ml.classify(idBytes),
      deps.ml.ocr(idBytes),
      deps.ml.faceMatch(selfieBytes, idBytes),
      deps.ml.liveness(selfieBytes),
      deps.ml.fraudCheck([idBytes, selfieBytes]),
    ])

    const t = config.kyc.thresholds
    const pass =
      ocr.confidence >= t.ocrMin &&
      faceMatch.match && faceMatch.confidence >= t.faceMatchMin &&
      liveness.live && liveness.confidence >= t.livenessMin &&
      !fraud.duplicate

    const mlSummary: Record<string, unknown> = { tier: 2, classify, ocr, faceMatch, liveness, fraud, pass }

    if (!pass) return { status: 'under_review', mlSummary }

    const { accountNumber } = await deps.adapter.openAccount({
      applicantMobile: application.applicantMobile,
      productType: application.productType,
      personalDetails: application.personalDetails,
    })
    return { status: 'approved', cbsAccountNumber: accountNumber, mlSummary }
  },
}
