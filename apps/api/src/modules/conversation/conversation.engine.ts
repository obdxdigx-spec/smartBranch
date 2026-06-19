import { OutboundMessage, NormalizedMessage } from '../whatsapp/types'

// STUB — replaced by the real engine in Task 6. Keeps the build green so the
// WhatsApp router can import it now.
export const conversationEngine = {
  async handle(_msg: NormalizedMessage): Promise<OutboundMessage> {
    return { kind: 'text', body: 'Service temporarily unavailable. Please try again shortly.' }
  },
}
