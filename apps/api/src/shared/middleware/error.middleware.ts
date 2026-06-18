import { Request, Response, NextFunction } from 'express'
import { AppError } from '../errors'
import { logger } from '../logger'

export function errorMiddleware(
  err: Error,
  _req: Request,
  res: Response,
  _next: NextFunction,
) {
  if (err instanceof AppError) {
    res.status(err.statusCode).json({ error: err.code, message: err.message })
    return
  }
  logger.error('Unhandled error', { message: err.message })
  res.status(500).json({ error: 'INTERNAL_ERROR', message: 'An unexpected error occurred' })
}
