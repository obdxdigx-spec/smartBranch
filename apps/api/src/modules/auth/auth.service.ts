import jwt from 'jsonwebtoken'
import { config } from '../../config'

export interface JWTPayload {
  customerId: string
  sessionId: string
  iat?: number
  exp?: number
}

export const authService = {
  issueToken(customerId: string, sessionId: string): string {
    return jwt.sign({ customerId, sessionId }, config.jwtSecret, { expiresIn: '30m' })
  },

  verifyToken(token: string): JWTPayload {
    return jwt.verify(token, config.jwtSecret) as JWTPayload
  },
}
