import { Router, Request, Response, NextFunction } from 'express'
import { v4 as uuidv4 } from 'uuid'
import { otpService } from './otp.service'
import { authService } from './auth.service'
import { createAdapter } from '../../adapters/cbs/adapter.factory'
import { audit } from '../audit/audit.service'
import { Errors, AppError } from '../../shared/errors'
import { logger } from '../../shared/logger'

export const authRouter = Router()
const adapter = createAdapter()

authRouter.post('/otp/send', async (req: Request, res: Response, next: NextFunction) => {
  const { mobile } = req.body
  if (!mobile || typeof mobile !== 'string') {
    return next(new AppError(400, 'mobile is required', 'VALIDATION_ERROR'))
  }
  try {
    const otp = await otpService.generate(mobile)
    // In production: call SMS gateway. In dev: log OTP.
    logger.info('OTP generated', { mobile })
    if (process.env.NODE_ENV !== 'production') {
      logger.info('[DEV] OTP generated — check your SMS stub or use a test endpoint to retrieve it', { mobile })
    }
    await audit.log({ actorType: 'customer', module: 'auth', operation: 'otp_send', status: 'success' })
    res.json({ message: 'OTP sent to your registered mobile number' })
  } catch (err) {
    next(err)
  }
})

authRouter.post('/otp/verify', async (req: Request, res: Response, next: NextFunction) => {
  const { mobile, otp } = req.body
  if (!mobile || typeof mobile !== 'string' || !otp || typeof otp !== 'string') {
    return next(new AppError(400, 'mobile and otp are required', 'VALIDATION_ERROR'))
  }
  try {
    await otpService.verify(mobile, otp)
    const customerId = await adapter.getCustomerByMobile(mobile)
    if (!customerId) throw Errors.unauthorized()

    const sessionId = uuidv4()
    const accounts = await adapter.getAccounts(customerId)
    const token = authService.issueToken(customerId, sessionId)

    await audit.log({ actorType: 'customer', actorId: customerId, module: 'auth', operation: 'login', resourceId: sessionId, status: 'success' })
    res.json({ token, accounts })
  } catch (err) {
    next(err)
  }
})
