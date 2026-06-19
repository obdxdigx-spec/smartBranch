import { NormalizedMessage, Button, ListSection } from '../types'

export interface WhatsAppAdapter {
  normalize(rawBody: unknown): NormalizedMessage | null
  sendText(to: string, body: string): Promise<void>
  sendButtons(to: string, body: string, buttons: Button[]): Promise<void>
  sendList(to: string, header: string, body: string, button: string, sections: ListSection[]): Promise<void>
  sendDocument(to: string, buffer: Buffer, filename: string, caption?: string): Promise<void>
  downloadMedia(mediaId: string): Promise<{ buffer: Buffer; mimeType: string }>
}
