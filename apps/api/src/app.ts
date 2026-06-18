import express from 'express'
import { errorMiddleware } from './shared/middleware/error.middleware'
import { authRouter } from './modules/auth/auth.router'
import { authMiddleware } from './shared/middleware/auth.middleware'

export function createApp() {
  const app = express()
  app.use(express.json())

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() })
  })

  app.use('/api/v1/auth', authRouter)

  // Protected routes — authMiddleware enforces JWT on all /api/v1/accounts routes
  app.use('/api/v1/accounts', authMiddleware)

  app.use(errorMiddleware)
  return app
}
