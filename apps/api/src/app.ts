import express from 'express'
import { errorMiddleware } from './shared/middleware/error.middleware'
import { authRouter } from './modules/auth/auth.router'
import { bankingRouter } from './modules/banking/banking.router'

export function createApp() {
  const app = express()
  app.use(express.json())

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() })
  })

  app.use('/api/v1/auth', authRouter)
  app.use('/api/v1', bankingRouter)

  app.use(errorMiddleware)
  return app
}
