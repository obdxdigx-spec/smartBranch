import { Router, Request, Response } from 'express'
import { config } from '../../config'
import { verifyWebhookSignature, whatsappService } from './whatsapp.service'
import { metaCloudAdapter } from './adapters/MetaCloudAdapter'
import { conversationEngine } from '../conversation/conversation.engine'
import { logger } from '../../shared/logger'

export const whatsappRouter = Router()

// Meta verification challenge
whatsappRouter.get('/webhook/whatsapp', (req: Request, res: Response) => {
  const mode = req.query['hub.mode']
  const token = req.query['hub.verify_token']
  const challenge = req.query['hub.challenge']
  if (mode === 'subscribe' && token === config.whatsapp.verifyToken) {
    res.status(200).send(String(challenge))
    return
  }
  res.sendStatus(403)
})

// Inbound messages — req.body is a raw Buffer (express.raw mounted in app.ts)
whatsappRouter.post('/webhook/whatsapp', async (req: Request, res: Response) => {
  const raw = req.body as Buffer
  if (!verifyWebhookSignature(raw, req.header('X-Hub-Signature-256'))) {
    res.sendStatus(401)
    return
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw.toString('utf8'))
  } catch {
    res.sendStatus(400)
    return
  }
  const msg = metaCloudAdapter.normalize(parsed)
  // Always 200 to Meta so it doesn't retry; process best-effort.
  res.sendStatus(200)
  if (!msg) return
  try {
    const outbound = await conversationEngine.handle(msg)
    await whatsappService.send(msg.from, outbound)
  } catch (err) {
    logger.error('Conversation handling failed', { error: String(err) })
  }
})
