import express from 'express'
import { errorMiddleware } from './shared/middleware/error.middleware'

export function createApp() {
  const app = express()
  app.use(express.json())

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() })
  })

  // Routers registered in later tasks
  app.use(errorMiddleware)
  return app
}
