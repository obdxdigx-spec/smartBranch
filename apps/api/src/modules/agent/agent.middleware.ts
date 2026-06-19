import jwt from 'jsonwebtoken'
import { Request, Response, NextFunction } from 'express'
import { config } from '../../config'
import { Errors } from '../../shared/errors'

export function agentMiddleware(req: Request, _res: Response, next: NextFunction) {
  const header = req.headers.authorization
  if (!header?.startsWith('Bearer ')) return next(Errors.unauthorized())
  try {
    const payload = jwt.verify(header.slice(7), config.jwtSecret) as { agentId: string; role: string }
    if (payload.role !== 'agent') return next(Errors.forbidden())
    ;(req as any).agentId = payload.agentId
    next()
  } catch {
    next(Errors.unauthorized())
  }
}
