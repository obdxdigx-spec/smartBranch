import { Router, Request, Response, NextFunction } from 'express'
import { kycService } from './kyc.service'
import { issueOnboardingToken, onboardingMiddleware } from './onboarding.auth'
import { otpService } from '../auth/otp.service'
import { AppError } from '../../shared/errors'
import { DocType } from './kyc.types'

export const kycRouter = Router()

kycRouter.post('/start', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { mobile, productType } = req.body ?? {}
    if (!mobile || typeof mobile !== 'string' || !productType || typeof productType !== 'string') {
      throw new AppError(400, 'mobile and productType are required', 'VALIDATION_ERROR')
    }
    const { applicationId, kycTier } = await kycService.createApplication({ applicantMobile: mobile, productType, channel: 'api' })
    await otpService.generate(mobile)
    res.status(201).json({ applicationId, kycTier })
  } catch (err) { next(err) }
})

kycRouter.post('/:id/verify-otp', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { otp } = req.body ?? {}
    if (!otp || typeof otp !== 'string') throw new AppError(400, 'otp is required', 'VALIDATION_ERROR')
    const mobile = await kycService.getApplicantMobile(req.params.id)
    if (!mobile) throw new AppError(404, 'application not found', 'NOT_FOUND')
    await otpService.verify(mobile, otp)
    res.json({ token: issueOnboardingToken(req.params.id) })
  } catch (err) { next(err) }
})

kycRouter.put('/:id', onboardingMiddleware, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { personalDetails } = req.body ?? {}
    if (!personalDetails || typeof personalDetails !== 'object') throw new AppError(400, 'personalDetails required', 'VALIDATION_ERROR')
    await kycService.updateDetails(req.params.id, personalDetails)
    res.json({ ok: true })
  } catch (err) { next(err) }
})

kycRouter.post('/:id/documents', onboardingMiddleware, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { docType, mimeType, base64 } = req.body ?? {}
    if (!docType || !mimeType || !base64) throw new AppError(400, 'docType, mimeType, base64 required', 'VALIDATION_ERROR')
    const { docId } = await kycService.addDocument(req.params.id, docType as DocType, mimeType, Buffer.from(base64, 'base64'))
    res.status(201).json({ docId })
  } catch (err) { next(err) }
})

kycRouter.post('/:id/submit', onboardingMiddleware, async (req: Request, res: Response, next: NextFunction) => {
  try {
    res.json(await kycService.submit(req.params.id))
  } catch (err) { next(err) }
})

kycRouter.get('/:id/status', onboardingMiddleware, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const status = await kycService.getStatus(req.params.id)
    if (!status) throw new AppError(404, 'application not found', 'NOT_FOUND')
    res.json(status)
  } catch (err) { next(err) }
})
