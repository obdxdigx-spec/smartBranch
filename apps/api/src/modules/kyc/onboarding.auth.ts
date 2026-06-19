import jwt from 'jsonwebtoken'
import { Request, Response, NextFunction } from 'express'
import { config } from '../../config'
import { Errors } from '../../shared/errors'

interface OnboardingPayload { applicationId: string; scope: 'onboarding' }

export function issueOnboardingToken(applicationId: string): string {
  return jwt.sign({ applicationId, scope: 'onboarding' }, config.jwtSecret, { expiresIn: '30m' })
}

export function onboardingMiddleware(req: Request, _res: Response, next: NextFunction) {
  const header = req.headers.authorization
  if (!header?.startsWith('Bearer ')) return next(Errors.unauthorized())
  try {
    const payload = jwt.verify(header.slice(7), config.jwtSecret) as OnboardingPayload
    if (payload.scope !== 'onboarding' || payload.applicationId !== req.params.id) return next(Errors.unauthorized())
    ;(req as any).applicationId = payload.applicationId
    next()
  } catch {
    next(Errors.unauthorized())
  }
}
