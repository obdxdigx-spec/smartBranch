import { createHmac } from 'crypto'
import { MetaCloudAdapter } from '../../../apps/api/src/modules/whatsapp/adapters/MetaCloudAdapter'
import { verifyWebhookSignature } from '../../../apps/api/src/modules/whatsapp/whatsapp.service'

const adapter = new MetaCloudAdapter()

function textPayload(from: string, body: string) {
  return { entry: [{ changes: [{ value: { messages: [{ from, id: 'wamid.1', timestamp: '1700000000', type: 'text', text: { body } }] } }] }] }
}

describe('MetaCloudAdapter.normalize', () => {
  it('normalizes a text message', () => {
    const msg = adapter.normalize(textPayload('919999999999', 'Hi'))
    expect(msg).toMatchObject({ from: '919999999999', type: 'text', text: 'Hi', messageId: 'wamid.1' })
  })

  it('normalizes an interactive list_reply', () => {
    const payload = { entry: [{ changes: [{ value: { messages: [{ from: '91', id: 'w2', timestamp: '1', type: 'interactive', interactive: { type: 'list_reply', list_reply: { id: 'menu_balance', title: 'Account Balance' } } }] } }] }] }
    const msg = adapter.normalize(payload)
    expect(msg).toMatchObject({ type: 'list_reply', listId: 'menu_balance' })
  })

  it('returns null for a status callback (no messages)', () => {
    const payload = { entry: [{ changes: [{ value: { statuses: [{ id: 's1', status: 'delivered' }] } }] }] }
    expect(adapter.normalize(payload)).toBeNull()
  })

  it('normalizes an interactive button_reply', () => {
    const payload = { entry: [{ changes: [{ value: { messages: [{ from: '91', id: 'w3', timestamp: '1', type: 'interactive', interactive: { type: 'button_reply', button_reply: { id: 'btn_balance', title: 'Balance' } } }] } }] }] }
    const msg = adapter.normalize(payload)
    expect(msg).toMatchObject({ type: 'button_reply', buttonId: 'btn_balance' })
  })
})

describe('verifyWebhookSignature', () => {
  const secret = process.env.WHATSAPP_WEBHOOK_SECRET as string

  it('accepts a correctly signed body', () => {
    const raw = Buffer.from(JSON.stringify(textPayload('91', 'Hi')))
    const sig = 'sha256=' + createHmac('sha256', secret).update(raw).digest('hex')
    expect(verifyWebhookSignature(raw, sig)).toBe(true)
  })

  it('rejects a tampered body', () => {
    const raw = Buffer.from('{"a":1}')
    const sig = 'sha256=' + createHmac('sha256', secret).update(Buffer.from('{"a":2}')).digest('hex')
    expect(verifyWebhookSignature(raw, sig)).toBe(false)
  })

  it('rejects a missing signature header', () => {
    expect(verifyWebhookSignature(Buffer.from('{}'), undefined)).toBe(false)
  })
})
