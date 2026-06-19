import { Router, Request, Response, NextFunction } from 'express'
import { agentMiddleware } from './agent.middleware'
import { agentAuth } from './agent.auth'
import { kycService } from '../kyc/kyc.service'
import { documentsService } from '../kyc/documents.service'
import { AppError, Errors } from '../../shared/errors'

export const agentRouter = Router()

agentRouter.post('/auth/login', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { username, password } = req.body ?? {}
    if (!username || !password) throw new AppError(400, 'username and password required', 'VALIDATION_ERROR')
    const result = await agentAuth.login(username, password)
    if (!result) throw Errors.unauthorized()
    res.json(result)
  } catch (err) { next(err) }
})

agentRouter.get('/kyc/queue', agentMiddleware, async (_req: Request, res: Response, next: NextFunction) => {
  try {
    res.json(await kycService.listQueue())
  } catch (err) { next(err) }
})

agentRouter.get('/kyc/:id', agentMiddleware, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const application = await kycService.getApplication(req.params.id)
    if (!application) throw new AppError(404, 'application not found', 'NOT_FOUND')
    const documents = await documentsService.listForApplication(req.params.id)
    res.json({ application, documents })
  } catch (err) { next(err) }
})

agentRouter.get('/kyc/:id/documents/:docId', agentMiddleware, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const doc = await documentsService.fetch(req.params.docId)
    if (!doc) throw new AppError(404, 'document not found', 'NOT_FOUND')
    res.setHeader('Content-Type', doc.mimeType)
    res.send(doc.bytes)
  } catch (err) { next(err) }
})

agentRouter.post('/kyc/:id/approve', agentMiddleware, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const agentId = (req as any).agentId
    res.json(await kycService.approve(req.params.id, agentId))
  } catch (err) { next(err) }
})

agentRouter.post('/kyc/:id/reject', agentMiddleware, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { reason } = req.body ?? {}
    if (!reason || typeof reason !== 'string') throw new AppError(400, 'reason is required', 'VALIDATION_ERROR')
    await kycService.reject(req.params.id, (req as any).agentId, reason)
    res.json({ ok: true })
  } catch (err) { next(err) }
})
