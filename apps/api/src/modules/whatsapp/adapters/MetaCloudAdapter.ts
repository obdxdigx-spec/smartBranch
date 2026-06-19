import { config } from '../../../config'
import { logger } from '../../../shared/logger'
import { WhatsAppAdapter } from './WhatsAppAdapter'
import { NormalizedMessage, Button, ListSection } from '../types'

const GRAPH = 'https://graph.facebook.com/v20.0'

export class MetaCloudAdapter implements WhatsAppAdapter {
  private get base() { return `${GRAPH}/${config.whatsapp.phoneNumberId}` }
  private get authHeader() { return { Authorization: `Bearer ${config.whatsapp.accessToken}` } }

  normalize(rawBody: unknown): NormalizedMessage | null {
    try {
      const body = rawBody as any
      const value = body?.entry?.[0]?.changes?.[0]?.value
      const message = value?.messages?.[0]
      if (!message) return null
      const base = { from: message.from as string, messageId: message.id as string, timestamp: parseInt(message.timestamp ?? '0', 10) }
      if (message.type === 'text') {
        return { ...base, type: 'text', text: message.text?.body }
      }
      if (message.type === 'interactive') {
        const i = message.interactive
        if (i?.type === 'button_reply') return { ...base, type: 'button_reply', buttonId: i.button_reply.id, text: i.button_reply.title }
        if (i?.type === 'list_reply') return { ...base, type: 'list_reply', listId: i.list_reply.id, text: i.list_reply.title }
      }
      if (message.type === 'image') {
        return { ...base, type: 'image', mediaId: message.image?.id, mimeType: message.image?.mime_type }
      }
      return null
    } catch (err) {
      logger.error('WhatsApp normalize failed', { error: String(err) })
      return null
    }
  }

  private async post(payload: Record<string, unknown>): Promise<void> {
    const res = await fetch(`${this.base}/messages`, {
      method: 'POST',
      headers: { ...this.authHeader, 'Content-Type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', ...payload }),
    })
    if (!res.ok) {
      logger.error('WhatsApp send failed', { status: res.status })
      throw new Error(`WhatsApp send failed: ${res.status}`)
    }
  }

  async sendText(to: string, body: string): Promise<void> {
    await this.post({ to, type: 'text', text: { body } })
  }

  async sendButtons(to: string, body: string, buttons: Button[]): Promise<void> {
    await this.post({
      to, type: 'interactive',
      interactive: {
        type: 'button', body: { text: body },
        action: { buttons: buttons.map(b => ({ type: 'reply', reply: { id: b.id, title: b.title } })) },
      },
    })
  }

  async sendList(to: string, header: string, body: string, button: string, sections: ListSection[]): Promise<void> {
    await this.post({
      to, type: 'interactive',
      interactive: {
        type: 'list', header: { type: 'text', text: header }, body: { text: body },
        action: { button, sections: sections.map(s => ({ title: s.title, rows: s.rows })) },
      },
    })
  }

  async sendDocument(to: string, buffer: Buffer, filename: string, caption?: string): Promise<void> {
    const form = new FormData()
    form.append('messaging_product', 'whatsapp')
    form.append('type', 'application/pdf')
    form.append('file', new Blob([new Uint8Array(buffer)], { type: 'application/pdf' }), filename)
    const upload = await fetch(`${this.base}/media`, { method: 'POST', headers: this.authHeader, body: form })
    if (!upload.ok) throw new Error(`WhatsApp media upload failed: ${upload.status}`)
    const mediaId = (await upload.json() as any).id as string
    await this.post({ to, type: 'document', document: { id: mediaId, filename, caption } })
  }

  async downloadMedia(mediaId: string): Promise<{ buffer: Buffer; mimeType: string }> {
    const metaRes = await fetch(`${GRAPH}/${mediaId}`, { headers: this.authHeader })
    if (!metaRes.ok) throw new Error(`WhatsApp media lookup failed: ${metaRes.status}`)
    const meta = (await metaRes.json()) as { url: string; mime_type: string }
    const binRes = await fetch(meta.url, { headers: this.authHeader })
    if (!binRes.ok) throw new Error(`WhatsApp media download failed: ${binRes.status}`)
    const buffer = Buffer.from(await binRes.arrayBuffer())
    return { buffer, mimeType: meta.mime_type }
  }
}

export const metaCloudAdapter = new MetaCloudAdapter()
