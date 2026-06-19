import { createHmac, timingSafeEqual } from 'crypto'
import { config } from '../../config'
import { metaCloudAdapter } from './adapters/MetaCloudAdapter'
import { OutboundMessage } from './types'

export function verifyWebhookSignature(rawBody: Buffer, signatureHeader: string | undefined): boolean {
  if (!signatureHeader || !signatureHeader.startsWith('sha256=')) return false
  const expected = createHmac('sha256', config.whatsapp.webhookSecret).update(rawBody).digest('hex')
  const provided = signatureHeader.slice('sha256='.length)
  if (provided.length !== expected.length) return false
  const a = Buffer.from(expected, 'hex')
  const b = Buffer.from(provided, 'hex')
  if (a.length !== b.length) return false
  return timingSafeEqual(a, b)
}

export const whatsappService = {
  async send(to: string, msg: OutboundMessage): Promise<void> {
    switch (msg.kind) {
      case 'text': return metaCloudAdapter.sendText(to, msg.body)
      case 'buttons': return metaCloudAdapter.sendButtons(to, msg.body, msg.buttons)
      case 'list': return metaCloudAdapter.sendList(to, msg.header, msg.body, msg.button, msg.sections)
      case 'document': return metaCloudAdapter.sendDocument(to, msg.buffer, msg.filename, msg.caption)
    }
  },
}
