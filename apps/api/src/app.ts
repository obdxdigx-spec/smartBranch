import express from 'express'
import rateLimit from 'express-rate-limit'
import { errorMiddleware } from './shared/middleware/error.middleware'
import { authRouter } from './modules/auth/auth.router'
import { bankingRouter } from './modules/banking/banking.router'
import { requestsRouter } from './modules/requests/requests.router'
import { whatsappRouter } from './modules/whatsapp/whatsapp.router'
import { kycRouter } from './modules/kyc/kyc.router'
import { agentRouter } from './modules/agent/kyc-review.router'

export function createApp() {
  const app = express()

  // Raw body ONLY for the WhatsApp webhook (needed for HMAC) — must precede express.json()
  app.use('/webhook/whatsapp', express.raw({ type: '*/*' }))
  app.use(express.json())

  // TODO Phase 2: replace in-memory store with Redis store before horizontal scale
  // (rate limits will not be shared across multiple API instances with in-memory store)
  const limiter = rateLimit({
    windowMs: 15 * 60 * 1000,  // 15 minutes
    max: 100,
    standardHeaders: true,
    legacyHeaders: false,
    skip: (req) => req.path.startsWith('/webhook/'),   // Meta bursts from few IPs; never throttle inbound webhooks
    message: { error: 'RATE_LIMITED', message: 'Too many requests, please try again later' },
  })
  app.use(limiter)

  const otpLimiter = rateLimit({
    windowMs: 60 * 1000,       // 1 minute
    max: 5,
    keyGenerator: (req) => req.body?.mobile ?? req.ip,
    message: { error: 'RATE_LIMITED', message: 'Too many OTP requests' },
  })
  app.use('/api/v1/auth/otp/send', otpLimiter)

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() })
  })

  app.use('/api/v1/auth', authRouter)
  app.use('/api/v1/onboarding', kycRouter)
  app.use('/api/v1/agent', agentRouter)
  app.use('/api/v1/requests', requestsRouter)
  app.use('/api/v1', bankingRouter)
  app.use('/', whatsappRouter)

  app.use(errorMiddleware)
  return app
}
