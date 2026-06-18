import { Request, Response, NextFunction } from 'express'
import { authService } from '../../modules/auth/auth.service'
import { Errors } from '../errors'

export function authMiddleware(req: Request, _res: Response, next: NextFunction) {
  const header = req.headers.authorization
  if (!header?.startsWith('Bearer ')) return next(Errors.unauthorized())
  try {
    const payload = authService.verifyToken(header.slice(7))
    ;(req as any).customerId = payload.customerId
    ;(req as any).sessionId = payload.sessionId
    next()
  } catch {
    next(Errors.unauthorized())
  }
}
