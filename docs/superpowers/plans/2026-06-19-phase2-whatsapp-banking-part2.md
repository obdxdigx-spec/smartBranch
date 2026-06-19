# SmartBranch Phase 2 — Part 2: WhatsApp Channel, Conversation Engine, Flows

> **For agentic workers:** This is the continuation of `2026-06-19-phase2-whatsapp-banking.md`. Complete Tasks 1–4 there first. Same Global Constraints apply. REQUIRED SUB-SKILL: superpowers:subagent-driven-development or superpowers:executing-plans.

---

## Task 5: WhatsApp Channel Layer

**Files:**
- Modify: `apps/api/src/config/index.ts` (add `whatsapp` block)
- Modify: `apps/api/jest.config.ts` (add `WHATSAPP_*` test defaults)
- Modify: `.env.example`
- Create: `apps/api/src/modules/whatsapp/types.ts`
- Create: `apps/api/src/modules/whatsapp/adapters/WhatsAppAdapter.ts`
- Create: `apps/api/src/modules/whatsapp/adapters/MetaCloudAdapter.ts`
- Create: `apps/api/src/modules/whatsapp/whatsapp.service.ts`
- Create: `apps/api/src/modules/whatsapp/whatsapp.router.ts`
- Modify: `apps/api/src/app.ts` (raw body + register router)
- Create: `tests/api/whatsapp/meta-cloud-adapter.test.ts`

**Interfaces:**
- Consumes: `config.whatsapp`, `conversationEngine.handle` (Task 6 — wired in Task 6 Step 9; until then the router calls a stub).
- Produces:
  - `types.ts`: `NormalizedMessage`, `OutboundMessage`, `Button`, `ListRow`, `ListSection`
  - `WhatsAppAdapter` interface
  - `MetaCloudAdapter implements WhatsAppAdapter` (exports a singleton `metaCloudAdapter`)
  - `verifyWebhookSignature(rawBody: Buffer, signatureHeader: string | undefined): boolean`
  - `whatsappService.send(to: string, msg: OutboundMessage): Promise<void>`

- [ ] **Step 1: Add `whatsapp` block to `config/index.ts`**

Add after the `bankName` line:

```typescript
  whatsapp: {
    phoneNumberId: requireEnv('WHATSAPP_PHONE_NUMBER_ID'),
    accessToken: requireEnv('WHATSAPP_ACCESS_TOKEN'),
    verifyToken: requireEnv('WHATSAPP_VERIFY_TOKEN'),
    webhookSecret: requireEnv('WHATSAPP_WEBHOOK_SECRET'),
  },
```

- [ ] **Step 2: Add `WHATSAPP_*` defaults to `jest.config.ts`**

Add to the env-default block at the top:

```typescript
process.env.WHATSAPP_PHONE_NUMBER_ID = process.env.WHATSAPP_PHONE_NUMBER_ID || 'test-phone-id'
process.env.WHATSAPP_ACCESS_TOKEN = process.env.WHATSAPP_ACCESS_TOKEN || 'test-access-token'
process.env.WHATSAPP_VERIFY_TOKEN = process.env.WHATSAPP_VERIFY_TOKEN || 'test-verify-token'
process.env.WHATSAPP_WEBHOOK_SECRET = process.env.WHATSAPP_WEBHOOK_SECRET || 'test-webhook-secret'
```

- [ ] **Step 3: Add the new vars to `.env.example`**

Append:

```bash
# WhatsApp (Meta Cloud API) — all required at startup
WHATSAPP_PHONE_NUMBER_ID=
WHATSAPP_ACCESS_TOKEN=
WHATSAPP_VERIFY_TOKEN=
WHATSAPP_WEBHOOK_SECRET=

# Bank display name (PDF header + WhatsApp messages) — required
BANK_NAME=SmartBranch Demo Bank
```

- [ ] **Step 4: Create `whatsapp/types.ts`**

```typescript
export interface NormalizedMessage {
  from: string          // E.164 mobile number, no '+'
  messageId: string
  type: 'text' | 'button_reply' | 'list_reply'
  text?: string
  buttonId?: string
  listId?: string
  timestamp: number
}

export interface Button { id: string; title: string }
export interface ListRow { id: string; title: string; description?: string }
export interface ListSection { title: string; rows: ListRow[] }

export type OutboundMessage =
  | { kind: 'text'; body: string }
  | { kind: 'buttons'; body: string; buttons: Button[] }
  | { kind: 'list'; header: string; body: string; button: string; sections: ListSection[] }
  | { kind: 'document'; buffer: Buffer; filename: string; caption?: string }
```

- [ ] **Step 5: Create `whatsapp/adapters/WhatsAppAdapter.ts`**

```typescript
import { NormalizedMessage, Button, ListSection } from '../types'

export interface WhatsAppAdapter {
  normalize(rawBody: unknown): NormalizedMessage | null
  sendText(to: string, body: string): Promise<void>
  sendButtons(to: string, body: string, buttons: Button[]): Promise<void>
  sendList(to: string, header: string, body: string, button: string, sections: ListSection[]): Promise<void>
  sendDocument(to: string, buffer: Buffer, filename: string, caption?: string): Promise<void>
}
```

- [ ] **Step 6: Create `whatsapp/adapters/MetaCloudAdapter.ts`**

Uses Node 20 global `fetch`/`FormData`/`Blob`.

```typescript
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
    form.append('file', new Blob([buffer], { type: 'application/pdf' }), filename)
    const upload = await fetch(`${this.base}/media`, { method: 'POST', headers: this.authHeader, body: form })
    if (!upload.ok) throw new Error(`WhatsApp media upload failed: ${upload.status}`)
    const mediaId = (await upload.json() as any).id as string
    await this.post({ to, type: 'document', document: { id: mediaId, filename, caption } })
  }
}

export const metaCloudAdapter = new MetaCloudAdapter()
```

- [ ] **Step 7: Create `whatsapp/whatsapp.service.ts`**

```typescript
import { createHmac, timingSafeEqual } from 'crypto'
import { config } from '../../config'
import { metaCloudAdapter } from './adapters/MetaCloudAdapter'
import { OutboundMessage } from './types'

export function verifyWebhookSignature(rawBody: Buffer, signatureHeader: string | undefined): boolean {
  if (!signatureHeader || !signatureHeader.startsWith('sha256=')) return false
  const expected = createHmac('sha256', config.whatsapp.webhookSecret).update(rawBody).digest('hex')
  const provided = signatureHeader.slice('sha256='.length)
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
```

- [ ] **Step 8: Create `whatsapp/whatsapp.router.ts`**

The POST handler calls the conversation engine (wired live in Task 6). To keep this task independently testable, import the engine lazily so Task 5 compiles before Task 6 exists — but since this plan executes in order, import it directly; Task 6 creates it. If executing Task 5 in isolation, create an empty `conversation.engine.ts` stub first. For the in-order build, the import below is correct.

```typescript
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
```

- [ ] **Step 9: Wire raw body + register router in `app.ts`**

Replace `createApp()` so the raw parser is mounted on the webhook path **before** `express.json()`, and the WhatsApp router is registered. Add the import:

```typescript
import { whatsappRouter } from './modules/whatsapp/whatsapp.router'
```

Then restructure the top of `createApp()` (raw before json):

```typescript
export function createApp() {
  const app = express()

  // Raw body ONLY for the WhatsApp webhook (needed for HMAC) — must precede express.json()
  app.use('/webhook/whatsapp', express.raw({ type: '*/*' }))
  app.use(express.json())

  // ...existing rate limiters (limiter, otpLimiter) stay here...

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() })
  })

  app.use('/api/v1/auth', authRouter)
  app.use('/api/v1', bankingRouter)
  app.use('/api/v1/requests', requestsRouter)
  app.use('/', whatsappRouter)

  app.use(errorMiddleware)
  return app
}
```

- [ ] **Step 10: Write `tests/api/whatsapp/meta-cloud-adapter.test.ts`**

```typescript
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
```

- [ ] **Step 11: Run test — verify it passes**

> This task depends on `conversation.engine.ts` (Task 6) for `app.ts`/router compilation. Run the adapter test in isolation now; full `tsc`/suite green is confirmed at the end of Task 6.

```bash
cd apps/api && npx jest ../../tests/api/whatsapp/meta-cloud-adapter.test.ts --no-coverage
```

Expected: PASS — 6 tests. (The test imports only `MetaCloudAdapter` and `whatsapp.service`, neither of which imports the engine, so it passes before Task 6.)

- [ ] **Step 12: Commit**

```bash
git add apps/api/src/config/index.ts apps/api/jest.config.ts .env.example apps/api/src/modules/whatsapp/ apps/api/src/app.ts tests/api/whatsapp/
git commit -m "feat: WhatsApp channel — Meta Cloud adapter, HMAC verify, webhook router, raw-body wiring"
```

---

## Task 6: Conversation Engine Core

**Files:**
- Create: `apps/api/src/modules/conversation/types.ts`
- Create: `apps/api/src/modules/conversation/flow.ts`
- Create: `apps/api/src/modules/conversation/session.service.ts`
- Create: `apps/api/src/modules/conversation/message.builder.ts`
- Create: `apps/api/src/modules/conversation/flow.router.ts`
- Create: `apps/api/src/modules/conversation/conversation.engine.ts`
- Create: `apps/api/src/modules/conversation/flows/idle.flow.ts`
- Create: `apps/api/src/modules/conversation/flows/auth.flow.ts`
- Create: `tests/api/conversation/conversation-engine.test.ts`

**Interfaces:**
- Consumes: `otpService`, `authService`, `createAdapter()`, `audit`, `sessionService`, `whatsapp/types`.
- Produces:
  - `types.ts`: `FlowId`, `ConversationSession`
  - `flow.ts`: `Flow`, `FlowResult`, `ENTER` sentinel message
  - `sessionService.get/save/clear`
  - `message.builder`: `buildText`, `buildButtons`, `buildList`, `buildDocument`, `buildMainMenu`, `buildAccountList`
  - `flowRouter.get(id): Flow` and `registerFlow(flow)` (banking/request flows register in Tasks 7–8)
  - `conversationEngine.handle(msg): Promise<OutboundMessage>`

- [ ] **Step 1: Create `conversation/types.ts`**

```typescript
import { Account } from '../../shared/types'

export type FlowId =
  | 'idle' | 'auth'
  | 'balance' | 'mini_statement' | 'full_statement'
  | 'withdrawal' | 'chequebook' | 'dd' | 'stop_cheque'
  | 'fd_enquiry' | 'loan_summary'

export interface ConversationSession {
  mobile: string
  customerId?: string
  jwtToken?: string
  accounts?: Account[]
  activeAccountId?: string
  flowId: FlowId
  flowState: string
  flowData: Record<string, unknown>
  pendingFlowId?: FlowId
}

export function createIdleSession(mobile: string): ConversationSession {
  return { mobile, flowId: 'idle', flowState: 'menu', flowData: {} }
}
```

- [ ] **Step 2: Create `conversation/flow.ts`**

```typescript
import { ConversationSession, FlowId } from './types'
import { NormalizedMessage, OutboundMessage } from '../whatsapp/types'

export interface FlowResult {
  session: ConversationSession
  // null ⇒ engine re-dispatches into session.flowId (used for menu selection & post-auth resume)
  outbound: OutboundMessage | null
}

export interface Flow {
  id: FlowId
  requiresAuth: boolean
  step(session: ConversationSession, msg: NormalizedMessage): Promise<FlowResult>
}

// Synthetic message used by the engine when re-entering a flow at its 'start' state.
export const ENTER: NormalizedMessage = { from: '', messageId: '__enter__', type: 'text', text: '', timestamp: 0 }
```

- [ ] **Step 3: Create `conversation/session.service.ts`**

```typescript
import { createClient } from 'redis'
import { config } from '../../config'
import { logger } from '../../shared/logger'
import { ConversationSession } from './types'

const TTL = 1800   // 30 minutes, refreshed on every save
const redis = createClient({ url: config.redis.url })
redis.connect().catch(err => logger.error('Redis connect error (session)', { error: String(err) }))

function key(mobile: string) { return `conv:${mobile}` }

export const sessionService = {
  async get(mobile: string): Promise<ConversationSession | null> {
    const raw = await redis.get(key(mobile))
    return raw ? (JSON.parse(raw) as ConversationSession) : null
  },
  async save(session: ConversationSession): Promise<void> {
    await redis.set(key(session.mobile), JSON.stringify(session), { EX: TTL })
  },
  async clear(mobile: string): Promise<void> {
    await redis.del(key(mobile))
  },
}
```

- [ ] **Step 4: Create `conversation/message.builder.ts`**

```typescript
import { OutboundMessage, Button, ListSection } from '../whatsapp/types'
import { maskAccount } from '../../shared/logger'
import { Account } from '../../shared/types'

export function buildText(body: string): OutboundMessage { return { kind: 'text', body } }
export function buildButtons(body: string, buttons: Button[]): OutboundMessage { return { kind: 'buttons', body, buttons } }
export function buildList(header: string, body: string, button: string, sections: ListSection[]): OutboundMessage {
  return { kind: 'list', header, body, button, sections }
}
export function buildDocument(buffer: Buffer, filename: string, caption?: string): OutboundMessage {
  return { kind: 'document', buffer, filename, caption }
}

export function buildMainMenu(): OutboundMessage {
  return buildList('SmartBranch Banking', 'Welcome! How can I help you today?', 'View Options', [
    {
      title: 'Banking',
      rows: [
        { id: 'menu_balance', title: 'Account Balance' },
        { id: 'menu_mini_statement', title: 'Mini Statement' },
        { id: 'menu_full_statement', title: 'Full Statement (PDF)' },
        { id: 'menu_fd', title: 'Fixed Deposit Enquiry' },
        { id: 'menu_loan', title: 'Loan Summary' },
      ],
    },
    {
      title: 'Service Requests',
      rows: [
        { id: 'menu_withdrawal', title: 'Cash Withdrawal' },
        { id: 'menu_chequebook', title: 'Cheque Book Request' },
        { id: 'menu_dd', title: 'Demand Draft' },
        { id: 'menu_stop_cheque', title: 'Stop Cheque' },
      ],
    },
  ])
}

export function buildAccountList(accounts: Account[]): OutboundMessage {
  return buildList('Select Account', 'Choose an account:', 'Accounts', [
    {
      title: 'Your Accounts',
      rows: accounts.map(a => ({ id: `acct:${a.id}`, title: maskAccount(a.id), description: a.productName })),
    },
  ])
}
```

- [ ] **Step 5: Create `conversation/flow.router.ts`**

```typescript
import { Flow } from './flow'
import { FlowId } from './types'
import { idleFlow } from './flows/idle.flow'
import { authFlow } from './flows/auth.flow'

const registry = new Map<FlowId, Flow>()

export function registerFlow(flow: Flow): void {
  registry.set(flow.id, flow)
}

export function getFlow(id: FlowId): Flow {
  const flow = registry.get(id)
  if (!flow) throw new Error(`No flow registered for id: ${id}`)
  return flow
}

// Core flows registered here; banking & request flows self-register on import (Tasks 7–8).
registerFlow(idleFlow)
registerFlow(authFlow)
```

- [ ] **Step 6: Create `conversation/flows/idle.flow.ts`**

```typescript
import { Flow, FlowResult } from '../flow'
import { ConversationSession, FlowId } from '../types'
import { NormalizedMessage } from '../../whatsapp/types'
import { buildMainMenu } from '../message.builder'

const MENU_MAP: Record<string, FlowId> = {
  menu_balance: 'balance',
  menu_mini_statement: 'mini_statement',
  menu_full_statement: 'full_statement',
  menu_fd: 'fd_enquiry',
  menu_loan: 'loan_summary',
  menu_withdrawal: 'withdrawal',
  menu_chequebook: 'chequebook',
  menu_dd: 'dd',
  menu_stop_cheque: 'stop_cheque',
}

export const idleFlow: Flow = {
  id: 'idle',
  requiresAuth: false,
  async step(session: ConversationSession, msg: NormalizedMessage): Promise<FlowResult> {
    if (msg.type === 'list_reply' && msg.listId && MENU_MAP[msg.listId]) {
      const target = MENU_MAP[msg.listId]
      // Re-dispatch into the selected flow at its 'start' state.
      return { session: { ...session, flowId: target, flowState: 'start', flowData: {} }, outbound: null }
    }
    return { session: { ...session, flowId: 'idle', flowState: 'menu' }, outbound: buildMainMenu() }
  },
}
```

- [ ] **Step 7: Create `conversation/flows/auth.flow.ts`**

```typescript
import { v4 as uuidv4 } from 'uuid'
import { Flow, FlowResult } from '../flow'
import { ConversationSession } from '../types'
import { NormalizedMessage } from '../../whatsapp/types'
import { otpService } from '../../auth/otp.service'
import { authService } from '../../auth/auth.service'
import { createAdapter } from '../../../adapters/cbs/adapter.factory'
import { audit } from '../../audit/audit.service'
import { AppError } from '../../../shared/errors'
import { buildText } from '../message.builder'

export const authFlow: Flow = {
  id: 'auth',
  requiresAuth: false,
  async step(session: ConversationSession, msg: NormalizedMessage): Promise<FlowResult> {
    if (msg.type !== 'text' || !msg.text?.trim()) {
      return { session, outbound: buildText('Please enter the 6-digit OTP sent to your registered mobile number.') }
    }
    try {
      await otpService.verify(session.mobile, msg.text.trim())
    } catch (err) {
      const message = err instanceof AppError ? err.message : 'Invalid OTP. Please try again.'
      return { session, outbound: buildText(message) }
    }

    const adapter = createAdapter()
    const customerId = await adapter.getCustomerByMobile(session.mobile)
    if (!customerId) {
      await audit.log({ actorType: 'customer', module: 'auth', operation: 'login', status: 'failure' })
      return { session: { ...session, flowId: 'idle', flowState: 'menu', flowData: {}, pendingFlowId: undefined },
        outbound: buildText('We could not find an account linked to this number. Please contact your bank.') }
    }

    const sessionId = uuidv4()
    const accounts = await adapter.getAccounts(customerId)
    const token = authService.issueToken(customerId, sessionId)
    await audit.log({ actorType: 'customer', actorId: customerId, module: 'auth', operation: 'login', resourceId: sessionId, status: 'success' })

    const resume = session.pendingFlowId ?? 'idle'
    // Re-dispatch into the resumed flow at its 'start' state.
    return {
      session: { ...session, customerId, jwtToken: token, accounts, flowId: resume, flowState: 'start', flowData: {}, pendingFlowId: undefined },
      outbound: null,
    }
  },
}
```

- [ ] **Step 8: Create `conversation/conversation.engine.ts`**

```typescript
import { OutboundMessage, NormalizedMessage } from '../whatsapp/types'
import { ConversationSession, createIdleSession } from './types'
import { Flow, FlowResult, ENTER } from './flow'
import { getFlow } from './flow.router'
import { sessionService } from './session.service'
import { otpService } from '../auth/otp.service'
import { authService } from '../auth/auth.service'
import { buildMainMenu, buildText } from './message.builder'

function isResetCommand(msg: NormalizedMessage): boolean {
  return msg.type === 'text' && ['menu', '0'].includes((msg.text ?? '').trim().toLowerCase())
}

function isAuthed(session: ConversationSession): boolean {
  if (!session.jwtToken) return false
  try { authService.verifyToken(session.jwtToken); return true } catch { return false }
}

async function dispatch(session: ConversationSession, msg: NormalizedMessage): Promise<FlowResult> {
  const flow: Flow = getFlow(session.flowId)
  if (flow.requiresAuth && !isAuthed(session)) {
    await otpService.generate(session.mobile)
    return {
      session: { ...session, flowId: 'auth', flowState: 'await_otp', pendingFlowId: session.flowId },
      outbound: buildText('Your OTP has been sent to your registered mobile number. Please enter it now.'),
    }
  }
  return flow.step(session, msg)
}

export const conversationEngine = {
  async handle(msg: NormalizedMessage): Promise<OutboundMessage> {
    let session = (await sessionService.get(msg.from)) ?? createIdleSession(msg.from)

    if (isResetCommand(msg)) {
      session = { ...session, flowId: 'idle', flowState: 'menu', flowData: {} }
      await sessionService.save(session)   // refresh TTL
      return buildMainMenu()
    }

    let result = await dispatch(session, msg)
    let guard = 0
    while (result.outbound === null && guard++ < 6) {
      result = await dispatch(result.session, ENTER)
    }

    await sessionService.save(result.session)   // refresh TTL
    return result.outbound ?? buildText('Something went wrong. Type "menu" to start again.')
  },
}
```

- [ ] **Step 9: Write `tests/api/conversation/conversation-engine.test.ts`**

```typescript
// Mock node-redis (shared store across otp + session clients) and the PG pool.
jest.mock('redis', () => {
  const store: Record<string, string> = {}
  const client = {
    connect: jest.fn().mockResolvedValue(undefined),
    get: jest.fn(async (k: string) => store[k] ?? null),
    set: jest.fn(async (k: string, v: string) => { store[k] = v; return 'OK' }),
    del: jest.fn(async (k: string) => { delete store[k]; return 1 }),
    ttl: jest.fn(async () => 60),
    incr: jest.fn(async (k: string) => { const n = parseInt(store[k] ?? '0', 10) + 1; store[k] = String(n); return n }),
    expire: jest.fn().mockResolvedValue(1),
  }
  return { createClient: jest.fn(() => client), __store: store, __client: client }
})
jest.mock('../../../apps/api/src/db/pool', () => ({ db: { query: jest.fn().mockResolvedValue({ rows: [] }) } }))

import { conversationEngine } from '../../../apps/api/src/modules/conversation/conversation.engine'
import { sessionService } from '../../../apps/api/src/modules/conversation/session.service'
// Importing flow.router triggers core flow registration; banking flows needed for resume test:
import '../../../apps/api/src/modules/conversation/flows/balance.flow'
const redis = require('redis')

const MOBILE = '919999999999'

function text(body: string) {
  return { from: MOBILE, messageId: 'm', type: 'text' as const, text: body, timestamp: 1 }
}
function listReply(id: string) {
  return { from: MOBILE, messageId: 'm', type: 'list_reply' as const, listId: id, timestamp: 1 }
}

beforeEach(async () => {
  for (const k of Object.keys(redis.__store)) delete redis.__store[k]
  await sessionService.clear(MOBILE)
})

describe('conversationEngine.handle', () => {
  it('shows the main menu for an unrecognized greeting', async () => {
    const out = await conversationEngine.handle(text('hi'))
    expect(out.kind).toBe('list')
  })

  it('gates an unauthenticated banking flow behind OTP', async () => {
    const out = await conversationEngine.handle(listReply('menu_balance'))
    expect(out.kind).toBe('text')
    if (out.kind === 'text') expect(out.body).toMatch(/OTP/i)
  })

  it('resumes the pending flow after a successful OTP', async () => {
    await conversationEngine.handle(listReply('menu_balance'))   // → auth gate, OTP generated
    const otp = redis.__store[`otp:${MOBILE}`]                   // read generated OTP from the mock store
    expect(otp).toBeTruthy()
    const out = await conversationEngine.handle(text(otp))
    // CUST001 has two accounts → balance flow asks for account selection (a list)
    expect(out.kind).toBe('list')
  })

  it('persists the session (TTL refresh) on every turn', async () => {
    await conversationEngine.handle(text('hi'))
    const saved = await sessionService.get(MOBILE)
    expect(saved).not.toBeNull()
    expect(redis.__client.set).toHaveBeenCalledWith(`conv:${MOBILE}`, expect.any(String), { EX: 1800 })
  })
})
```

- [ ] **Step 10: Run engine test + full type check**

> Requires `balance.flow.ts` to exist for the resume test import. If executing strictly task-by-task, create `balance.flow.ts` (Task 7 Step 1) before running this; otherwise run the first two engine tests now and the full set after Task 7.

```bash
cd apps/api && npx jest ../../tests/api/conversation/conversation-engine.test.ts --no-coverage
```

Expected (after Task 7 exists): PASS — 4 tests.

- [ ] **Step 11: Commit**

```bash
git add apps/api/src/modules/conversation/ tests/api/conversation/conversation-engine.test.ts
git commit -m "feat: conversation engine — Redis session FSM, auth gate, menu dispatch, idle/auth flows"
```

---

## Task 7: Banking Flows (balance, mini-statement, full-statement, FD, loan)

**Files:**
- Create: `apps/api/src/modules/conversation/flows/balance.flow.ts`
- Create: `apps/api/src/modules/conversation/flows/mini-statement.flow.ts`
- Create: `apps/api/src/modules/conversation/flows/full-statement.flow.ts`
- Create: `apps/api/src/modules/conversation/flows/fd-enquiry.flow.ts`
- Create: `apps/api/src/modules/conversation/flows/loan-summary.flow.ts`
- Modify: `apps/api/src/modules/conversation/flow.router.ts` (register the five flows)
- Create: `tests/api/conversation/flows/balance.flow.test.ts`
- Create: `tests/api/conversation/flows/full-statement.flow.test.ts`

**Interfaces:**
- Consumes: `bankingService` (balance/statement/FD/loan), `generateStatementPdf`, `message.builder`, `config.bankName`.
- Produces: `balanceFlow`, `miniStatementFlow`, `fullStatementFlow`, `fdEnquiryFlow`, `loanSummaryFlow` (each `requiresAuth: true`), self-registered via `flow.router` import.

**Shared helper (used by all flows in this task):** account selection. Each flow embeds this inline (no new shared file — keeps flows self-contained). Pattern:

```typescript
function selectedAccountId(msg: NormalizedMessage): string | null {
  return msg.type === 'list_reply' && msg.listId?.startsWith('acct:') ? msg.listId.slice('acct:'.length) : null
}
```

- [ ] **Step 1: Create `balance.flow.ts`**

```typescript
import { Flow, FlowResult } from '../flow'
import { registerFlow } from '../flow.router'
import { ConversationSession } from '../types'
import { NormalizedMessage } from '../../whatsapp/types'
import { bankingService } from '../../banking/banking.service'
import { buildText, buildAccountList } from '../message.builder'
import { maskAccount } from '../../../shared/logger'

function selectedAccountId(msg: NormalizedMessage): string | null {
  return msg.type === 'list_reply' && msg.listId?.startsWith('acct:') ? msg.listId.slice('acct:'.length) : null
}

async function showBalance(session: ConversationSession, accountId: string): Promise<FlowResult> {
  const b = await bankingService.getBalance(session.customerId!, accountId)
  const body = `Account ${maskAccount(accountId)}\nBalance: ${b.currency} ${b.balance.toFixed(2)}\nAvailable: ${b.currency} ${b.availableBalance.toFixed(2)}`
  return { session: { ...session, flowId: 'idle', flowState: 'menu', flowData: {} }, outbound: buildText(body) }
}

export const balanceFlow: Flow = {
  id: 'balance',
  requiresAuth: true,
  async step(session: ConversationSession, msg: NormalizedMessage): Promise<FlowResult> {
    const accounts = session.accounts ?? []
    if (session.flowState === 'start') {
      if (accounts.length === 0) return { session: { ...session, flowId: 'idle', flowState: 'menu' }, outbound: buildText('No accounts found.') }
      if (accounts.length === 1) return showBalance(session, accounts[0].id)
      return { session: { ...session, flowState: 'await_account' }, outbound: buildAccountList(accounts) }
    }
    // await_account
    const id = selectedAccountId(msg)
    if (!id || !accounts.some(a => a.id === id)) {
      return { session, outbound: buildAccountList(accounts) }
    }
    return showBalance(session, id)
  },
}

registerFlow(balanceFlow)
```

- [ ] **Step 2: Create `mini-statement.flow.ts`**

Shows the last 5 transactions over a fixed recent window (last 90 days from today).

```typescript
import { Flow, FlowResult } from '../flow'
import { registerFlow } from '../flow.router'
import { ConversationSession } from '../types'
import { NormalizedMessage } from '../../whatsapp/types'
import { bankingService } from '../../banking/banking.service'
import { buildText, buildAccountList } from '../message.builder'
import { maskAccount } from '../../../shared/logger'

function selectedAccountId(msg: NormalizedMessage): string | null {
  return msg.type === 'list_reply' && msg.listId?.startsWith('acct:') ? msg.listId.slice('acct:'.length) : null
}

function isoDaysAgo(days: number): string {
  const d = new Date(); d.setUTCDate(d.getUTCDate() - days); return d.toISOString().slice(0, 10)
}

async function showMini(session: ConversationSession, accountId: string): Promise<FlowResult> {
  const txns = await bankingService.getStatement(session.customerId!, { accountId, from: isoDaysAgo(90), to: new Date().toISOString().slice(0, 10) })
  const last5 = txns.slice(0, 5)
  const lines = last5.length
    ? last5.map(t => `${t.date}  ${t.type === 'credit' ? '+' : '-'}${t.amount.toFixed(2)}  ${t.description}`).join('\n')
    : 'No recent transactions.'
  return { session: { ...session, flowId: 'idle', flowState: 'menu', flowData: {} },
    outbound: buildText(`Mini Statement — ${maskAccount(accountId)}\n\n${lines}`) }
}

export const miniStatementFlow: Flow = {
  id: 'mini_statement',
  requiresAuth: true,
  async step(session: ConversationSession, msg: NormalizedMessage): Promise<FlowResult> {
    const accounts = session.accounts ?? []
    if (session.flowState === 'start') {
      if (accounts.length === 0) return { session: { ...session, flowId: 'idle', flowState: 'menu' }, outbound: buildText('No accounts found.') }
      if (accounts.length === 1) return showMini(session, accounts[0].id)
      return { session: { ...session, flowState: 'await_account' }, outbound: buildAccountList(accounts) }
    }
    const id = selectedAccountId(msg)
    if (!id || !accounts.some(a => a.id === id)) return { session, outbound: buildAccountList(accounts) }
    return showMini(session, id)
  },
}

registerFlow(miniStatementFlow)
```

- [ ] **Step 3: Create `full-statement.flow.ts`**

```typescript
import { Flow, FlowResult } from '../flow'
import { registerFlow } from '../flow.router'
import { ConversationSession } from '../types'
import { NormalizedMessage } from '../../whatsapp/types'
import { bankingService } from '../../banking/banking.service'
import { createAdapter } from '../../../adapters/cbs/adapter.factory'
import { generateStatementPdf } from '../../banking/pdf.service'
import { config } from '../../../config'
import { buildText, buildAccountList, buildDocument } from '../message.builder'

function selectedAccountId(msg: NormalizedMessage): string | null {
  return msg.type === 'list_reply' && msg.listId?.startsWith('acct:') ? msg.listId.slice('acct:'.length) : null
}

function parseDate(input: string): string | null {
  const m = input.trim().match(/^(\d{2})\/(\d{2})\/(\d{4})$/)
  if (!m) return null
  const iso = `${m[3]}-${m[2]}-${m[1]}`
  const d = new Date(iso)
  return isNaN(d.getTime()) ? null : iso
}

function daysBetween(from: string, to: string): number {
  return (new Date(to).getTime() - new Date(from).getTime()) / (1000 * 60 * 60 * 24)
}

export const fullStatementFlow: Flow = {
  id: 'full_statement',
  requiresAuth: true,
  async step(session: ConversationSession, msg: NormalizedMessage): Promise<FlowResult> {
    const accounts = session.accounts ?? []
    const state = session.flowState

    if (state === 'start') {
      if (accounts.length === 0) return { session: { ...session, flowId: 'idle', flowState: 'menu' }, outbound: buildText('No accounts found.') }
      if (accounts.length === 1) {
        return { session: { ...session, activeAccountId: accounts[0].id, flowState: 'await_from' }, outbound: buildText('Enter the start date (DD/MM/YYYY):') }
      }
      return { session: { ...session, flowState: 'await_account' }, outbound: buildAccountList(accounts) }
    }

    if (state === 'await_account') {
      const id = selectedAccountId(msg)
      if (!id || !accounts.some(a => a.id === id)) return { session, outbound: buildAccountList(accounts) }
      return { session: { ...session, activeAccountId: id, flowState: 'await_from' }, outbound: buildText('Enter the start date (DD/MM/YYYY):') }
    }

    if (state === 'await_from') {
      const iso = msg.type === 'text' ? parseDate(msg.text ?? '') : null
      if (!iso) return { session, outbound: buildText('Invalid date. Please enter the start date as DD/MM/YYYY:') }
      return { session: { ...session, flowData: { from: iso }, flowState: 'await_to' }, outbound: buildText('Enter the end date (DD/MM/YYYY):') }
    }

    // await_to
    const toIso = msg.type === 'text' ? parseDate(msg.text ?? '') : null
    if (!toIso) return { session, outbound: buildText('Invalid date. Please enter the end date as DD/MM/YYYY:') }
    const from = session.flowData.from as string
    if (daysBetween(from, toIso) < 0) return { session, outbound: buildText('End date must be after the start date. Enter the end date (DD/MM/YYYY):') }
    if (daysBetween(from, toIso) > 90) return { session, outbound: buildText('Statement range cannot exceed 90 days. Enter a closer end date (DD/MM/YYYY):') }

    const accountId = session.activeAccountId!
    const txns = await bankingService.getStatement(session.customerId!, { accountId, from, to: toIso })
    const account = await createAdapter().getAccountDetails(accountId)
    const pdf = await generateStatementPdf(account, txns, from, toIso, config.bankName)
    return {
      session: { ...session, flowId: 'idle', flowState: 'menu', flowData: {} },
      outbound: buildDocument(pdf, `statement-${from}-${toIso}.pdf`, 'Your account statement'),
    }
  },
}

registerFlow(fullStatementFlow)
```

- [ ] **Step 4: Create `fd-enquiry.flow.ts`**

```typescript
import { Flow, FlowResult } from '../flow'
import { registerFlow } from '../flow.router'
import { ConversationSession } from '../types'
import { NormalizedMessage } from '../../whatsapp/types'
import { bankingService } from '../../banking/banking.service'
import { buildText, buildAccountList } from '../message.builder'

function selectedAccountId(msg: NormalizedMessage): string | null {
  return msg.type === 'list_reply' && msg.listId?.startsWith('acct:') ? msg.listId.slice('acct:'.length) : null
}

async function showFD(session: ConversationSession, accountId: string): Promise<FlowResult> {
  const fds = await bankingService.getFDSummary(session.customerId!, accountId)
  const body = fds.length
    ? fds.map(f => `FD ${f.fdNumber}\nPrincipal: ${f.currency} ${f.principalAmount.toFixed(2)} @ ${f.interestRate}%\nMatures ${f.maturityDate} → ${f.currency} ${f.maturityAmount.toFixed(2)}`).join('\n\n')
    : 'No fixed deposits found for this account.'
  return { session: { ...session, flowId: 'idle', flowState: 'menu', flowData: {} }, outbound: buildText(body) }
}

export const fdEnquiryFlow: Flow = {
  id: 'fd_enquiry',
  requiresAuth: true,
  async step(session: ConversationSession, msg: NormalizedMessage): Promise<FlowResult> {
    const accounts = session.accounts ?? []
    if (session.flowState === 'start') {
      if (accounts.length === 0) return { session: { ...session, flowId: 'idle', flowState: 'menu' }, outbound: buildText('No accounts found.') }
      if (accounts.length === 1) return showFD(session, accounts[0].id)
      return { session: { ...session, flowState: 'await_account' }, outbound: buildAccountList(accounts) }
    }
    const id = selectedAccountId(msg)
    if (!id || !accounts.some(a => a.id === id)) return { session, outbound: buildAccountList(accounts) }
    return showFD(session, id)
  },
}

registerFlow(fdEnquiryFlow)
```

- [ ] **Step 5: Create `loan-summary.flow.ts`**

```typescript
import { Flow, FlowResult } from '../flow'
import { registerFlow } from '../flow.router'
import { ConversationSession } from '../types'
import { NormalizedMessage } from '../../whatsapp/types'
import { bankingService } from '../../banking/banking.service'
import { AppError } from '../../../shared/errors'
import { buildText, buildAccountList } from '../message.builder'

function selectedAccountId(msg: NormalizedMessage): string | null {
  return msg.type === 'list_reply' && msg.listId?.startsWith('acct:') ? msg.listId.slice('acct:'.length) : null
}

async function showLoan(session: ConversationSession, accountId: string): Promise<FlowResult> {
  let body: string
  try {
    const l = await bankingService.getLoanSummary(session.customerId!, accountId)
    body = `Loan ${l.loanNumber}\nOutstanding: ${l.currency} ${l.outstandingBalance.toFixed(2)}\nEMI: ${l.currency} ${l.emiAmount.toFixed(2)}\nNext due: ${l.nextDueDate}`
  } catch (err) {
    if (err instanceof AppError && err.statusCode === 404) body = 'No loan found for this account.'
    else throw err
  }
  return { session: { ...session, flowId: 'idle', flowState: 'menu', flowData: {} }, outbound: buildText(body) }
}

export const loanSummaryFlow: Flow = {
  id: 'loan_summary',
  requiresAuth: true,
  async step(session: ConversationSession, msg: NormalizedMessage): Promise<FlowResult> {
    const accounts = session.accounts ?? []
    if (session.flowState === 'start') {
      if (accounts.length === 0) return { session: { ...session, flowId: 'idle', flowState: 'menu' }, outbound: buildText('No accounts found.') }
      if (accounts.length === 1) return showLoan(session, accounts[0].id)
      return { session: { ...session, flowState: 'await_account' }, outbound: buildAccountList(accounts) }
    }
    const id = selectedAccountId(msg)
    if (!id || !accounts.some(a => a.id === id)) return { session, outbound: buildAccountList(accounts) }
    return showLoan(session, id)
  },
}

registerFlow(loanSummaryFlow)
```

> Note on loan 404: `bankingService.getLoanSummary` wraps the adapter's "no loan" error. The MockAdapter throws a plain `Error` (not `AppError`), which `bankingService` converts to `cbsUnavailable()` (503). To return a clean "no loan" message, `getLoanSummary` in `banking.service.ts` must distinguish "not found". **Adjust Task 4 Step 3** `getLoanSummary` catch to rethrow a 404 when the adapter signals no loan: wrap the adapter call and, on a thrown plain `Error`, throw `Errors.accountNotFound(accountId)`. Concretely, the `getLoanSummary` body becomes:

```typescript
  async getLoanSummary(customerId: string, accountId: string) {
    const accounts = await adapter.getAccounts(customerId)
    if (!accounts.find(a => a.id === accountId)) throw Errors.accountNotFound(accountId)
    let loan
    try {
      loan = await adapter.getLoanSummary(accountId)
    } catch {
      throw Errors.accountNotFound(accountId)   // adapter signals "no loan" → 404
    }
    await audit.log({ actorType: 'customer', actorId: customerId, module: 'banking', operation: 'get_loan', resourceId: accountId, status: 'success' })
    return loan
  },
```

(If Task 4 was already committed with the simpler version, apply this as a small follow-up edit in this task and include it in the Task 7 commit.)

- [ ] **Step 6: Register flows — already done via self-registration**

Each flow file calls `registerFlow(...)` at module load. They register when imported. The engine imports flows transitively only if something imports them. Add explicit imports so registration happens at app startup — append to the bottom of `flow.router.ts`:

```typescript
import './flows/balance.flow'
import './flows/mini-statement.flow'
import './flows/full-statement.flow'
import './flows/fd-enquiry.flow'
import './flows/loan-summary.flow'
```

> These imports run after `registerFlow` is defined and after idle/auth registration, so the registry is fully populated when `getFlow` is first called. (Service-request flow imports are appended in Task 8.)

- [ ] **Step 7: Write `tests/api/conversation/flows/balance.flow.test.ts`**

```typescript
jest.mock('redis', () => {
  const store: Record<string, string> = {}
  const client = {
    connect: jest.fn().mockResolvedValue(undefined),
    get: jest.fn(async (k: string) => store[k] ?? null),
    set: jest.fn(async (k: string, v: string) => { store[k] = v; return 'OK' }),
    del: jest.fn(async (k: string) => { delete store[k]; return 1 }),
    ttl: jest.fn(async () => 60), incr: jest.fn(async () => 1), expire: jest.fn().mockResolvedValue(1),
  }
  return { createClient: jest.fn(() => client) }
})
jest.mock('../../../../apps/api/src/db/pool', () => ({ db: { query: jest.fn().mockResolvedValue({ rows: [] }) } }))

import { balanceFlow } from '../../../../apps/api/src/modules/conversation/flows/balance.flow'
import { ConversationSession } from '../../../../apps/api/src/modules/conversation/types'

function authedSession(): ConversationSession {
  return {
    mobile: '919999999999', customerId: 'CUST001', jwtToken: 'token',
    accounts: [
      { id: 'ACC001', customerId: 'CUST001', type: 'savings', currency: 'INR', balance: 125000.5, availableBalance: 120000.5, status: 'active', productName: 'Savings' },
      { id: 'ACC002', customerId: 'CUST001', type: 'fd', currency: 'INR', balance: 500000, availableBalance: 0, status: 'active', productName: 'FD' },
    ],
    flowId: 'balance', flowState: 'start', flowData: {},
  }
}

describe('balanceFlow', () => {
  it('asks for account selection when the customer has multiple accounts', async () => {
    const res = await balanceFlow.step(authedSession(), { from: '91', messageId: 'm', type: 'text', text: '', timestamp: 0 })
    expect(res.outbound?.kind).toBe('list')
    expect(res.session.flowState).toBe('await_account')
  })

  it('returns the balance after the account is selected', async () => {
    const s = { ...authedSession(), flowState: 'await_account' }
    const res = await balanceFlow.step(s, { from: '91', messageId: 'm', type: 'list_reply', listId: 'acct:ACC001', timestamp: 0 })
    expect(res.outbound?.kind).toBe('text')
    if (res.outbound?.kind === 'text') expect(res.outbound.body).toMatch(/Balance/)
    expect(res.session.flowId).toBe('idle')
  })

  it('re-prompts when an invalid account is selected', async () => {
    const s = { ...authedSession(), flowState: 'await_account' }
    const res = await balanceFlow.step(s, { from: '91', messageId: 'm', type: 'list_reply', listId: 'acct:NOPE', timestamp: 0 })
    expect(res.outbound?.kind).toBe('list')
  })
})
```

- [ ] **Step 8: Write `tests/api/conversation/flows/full-statement.flow.test.ts`**

```typescript
jest.mock('redis', () => {
  const store: Record<string, string> = {}
  const client = {
    connect: jest.fn().mockResolvedValue(undefined),
    get: jest.fn(async (k: string) => store[k] ?? null),
    set: jest.fn(async (k: string, v: string) => { store[k] = v; return 'OK' }),
    del: jest.fn(async (k: string) => { delete store[k]; return 1 }),
    ttl: jest.fn(async () => 60), incr: jest.fn(async () => 1), expire: jest.fn().mockResolvedValue(1),
  }
  return { createClient: jest.fn(() => client) }
})
jest.mock('../../../../apps/api/src/db/pool', () => ({ db: { query: jest.fn().mockResolvedValue({ rows: [] }) } }))

import { fullStatementFlow } from '../../../../apps/api/src/modules/conversation/flows/full-statement.flow'
import { ConversationSession } from '../../../../apps/api/src/modules/conversation/types'

function singleAccountSession(): ConversationSession {
  return {
    mobile: '919999999999', customerId: 'CUST001', jwtToken: 'token',
    accounts: [{ id: 'ACC001', customerId: 'CUST001', type: 'savings', currency: 'INR', balance: 1, availableBalance: 1, status: 'active', productName: 'Savings' }],
    flowId: 'full_statement', flowState: 'start', flowData: {},
  }
}
const m = (text: string, type: 'text' | 'list_reply' = 'text') => ({ from: '91', messageId: 'm', type, text, timestamp: 0 } as any)

describe('fullStatementFlow', () => {
  it('walks start → await_from → await_to → PDF document', async () => {
    let res = await fullStatementFlow.step(singleAccountSession(), m(''))
    expect(res.session.flowState).toBe('await_from')

    res = await fullStatementFlow.step(res.session, m('01/01/2026'))
    expect(res.session.flowState).toBe('await_to')

    res = await fullStatementFlow.step(res.session, m('31/01/2026'))
    expect(res.outbound?.kind).toBe('document')
    if (res.outbound?.kind === 'document') {
      expect(res.outbound.buffer.subarray(0, 5).toString('latin1')).toBe('%PDF-')
    }
    expect(res.session.flowId).toBe('idle')
  })

  it('rejects an invalid start date', async () => {
    const s = { ...singleAccountSession(), flowState: 'await_from' }
    const res = await fullStatementFlow.step(s, m('2026-01-01'))
    expect(res.outbound?.kind).toBe('text')
    expect(res.session.flowState).toBe('await_from')
  })

  it('rejects a range over 90 days', async () => {
    const s = { ...singleAccountSession(), flowState: 'await_to', flowData: { from: '2026-01-01' } }
    const res = await fullStatementFlow.step(s, m('30/06/2026'))
    if (res.outbound?.kind === 'text') expect(res.outbound.body).toMatch(/90 days/)
    expect(res.session.flowState).toBe('await_to')
  })
})
```

- [ ] **Step 9: Run banking-flow tests + engine test + tsc**

```bash
cd apps/api && npx jest ../../tests/api/conversation/ --no-coverage && npx tsc --noEmit
```

Expected: PASS — engine (4) + balance (3) + full-statement (3); `tsc` clean.

- [ ] **Step 10: Commit**

```bash
git add apps/api/src/modules/conversation/flows/ apps/api/src/modules/conversation/flow.router.ts apps/api/src/modules/banking/banking.service.ts tests/api/conversation/flows/
git commit -m "feat: WhatsApp banking flows — balance, mini/full statement (PDF), FD enquiry, loan summary"
```

---

## Task 8: Service-Request Flows (withdrawal, chequebook, dd, stop-cheque)

**Files:**
- Create: `apps/api/src/modules/conversation/flows/withdrawal.flow.ts`
- Create: `apps/api/src/modules/conversation/flows/chequebook.flow.ts`
- Create: `apps/api/src/modules/conversation/flows/dd.flow.ts`
- Create: `apps/api/src/modules/conversation/flows/stop-cheque.flow.ts`
- Modify: `apps/api/src/modules/conversation/flow.router.ts` (import the four flows)
- Create: `tests/api/conversation/flows/withdrawal.flow.test.ts`
- Create: `tests/api/conversation/flows/stop-cheque.flow.test.ts`

**Interfaces:**
- Consumes: `requestsService.createRequest`, `message.builder`.
- Produces: `withdrawalFlow`, `chequebookFlow`, `ddFlow`, `stopChequeFlow` (each `requiresAuth: true`), self-registered.

**Shared confirm helper (inline in each flow):** confirmation uses `buildButtons` with ids `confirm_yes` / `confirm_no`.

- [ ] **Step 1: Create `withdrawal.flow.ts`**

```typescript
import { Flow, FlowResult } from '../flow'
import { registerFlow } from '../flow.router'
import { ConversationSession } from '../types'
import { NormalizedMessage } from '../../whatsapp/types'
import { requestsService } from '../../requests/requests.service'
import { buildText, buildButtons, buildAccountList } from '../message.builder'

function selectedAccountId(msg: NormalizedMessage): string | null {
  return msg.type === 'list_reply' && msg.listId?.startsWith('acct:') ? msg.listId.slice('acct:'.length) : null
}
const confirmButtons = () => buildButtons('Confirm this request?', [{ id: 'confirm_yes', title: 'Confirm' }, { id: 'confirm_no', title: 'Cancel' }])
const reset = (s: ConversationSession): ConversationSession => ({ ...s, flowId: 'idle', flowState: 'menu', flowData: {} })

export const withdrawalFlow: Flow = {
  id: 'withdrawal',
  requiresAuth: true,
  async step(session: ConversationSession, msg: NormalizedMessage): Promise<FlowResult> {
    const accounts = session.accounts ?? []
    const state = session.flowState

    if (state === 'start') {
      if (accounts.length === 1) return { session: { ...session, activeAccountId: accounts[0].id, flowState: 'await_amount' }, outbound: buildText('Enter the withdrawal amount:') }
      return { session: { ...session, flowState: 'await_account' }, outbound: buildAccountList(accounts) }
    }
    if (state === 'await_account') {
      const id = selectedAccountId(msg)
      if (!id || !accounts.some(a => a.id === id)) return { session, outbound: buildAccountList(accounts) }
      return { session: { ...session, activeAccountId: id, flowState: 'await_amount' }, outbound: buildText('Enter the withdrawal amount:') }
    }
    if (state === 'await_amount') {
      const amount = Number((msg.text ?? '').trim())
      if (!Number.isFinite(amount) || amount <= 0) return { session, outbound: buildText('Please enter a valid amount:') }
      return { session: { ...session, flowData: { ...session.flowData, amount }, flowState: 'await_branch' }, outbound: buildText('Which branch will you collect from?') }
    }
    if (state === 'await_branch') {
      const branch = (msg.text ?? '').trim()
      if (!branch) return { session, outbound: buildText('Please enter the branch name:') }
      return { session: { ...session, flowData: { ...session.flowData, branch }, flowState: 'await_slot' }, outbound: buildText('Preferred date & time (e.g. 25/06/2026 11:00)?') }
    }
    if (state === 'await_slot') {
      const slot = (msg.text ?? '').trim()
      if (!slot) return { session, outbound: buildText('Please enter your preferred date & time:') }
      const data = { ...session.flowData, slot }
      const summary = `Cash Withdrawal\nAmount: ${data.amount}\nBranch: ${data.branch}\nSlot: ${data.slot}`
      return { session: { ...session, flowData: data, flowState: 'await_confirm' }, outbound: buildButtons(summary, [{ id: 'confirm_yes', title: 'Confirm' }, { id: 'confirm_no', title: 'Cancel' }]) }
    }
    // await_confirm
    if (msg.type === 'button_reply' && msg.buttonId === 'confirm_yes') {
      const { referenceNumber } = await requestsService.createRequest({
        customerId: session.customerId!, accountId: session.activeAccountId!,
        operationType: 'withdrawal', data: session.flowData, channel: 'whatsapp',
      })
      return { session: reset(session), outbound: buildText(`Your cash withdrawal request is submitted.\nReference: ${referenceNumber}`) }
    }
    if (msg.type === 'button_reply' && msg.buttonId === 'confirm_no') {
      return { session: reset(session), outbound: buildText('Request cancelled. Type "menu" for options.') }
    }
    return { session, outbound: confirmButtons() }
  },
}

registerFlow(withdrawalFlow)
```

- [ ] **Step 2: Create `chequebook.flow.ts`**

```typescript
import { Flow, FlowResult } from '../flow'
import { registerFlow } from '../flow.router'
import { ConversationSession } from '../types'
import { NormalizedMessage } from '../../whatsapp/types'
import { requestsService } from '../../requests/requests.service'
import { buildText, buildButtons, buildAccountList } from '../message.builder'

function selectedAccountId(msg: NormalizedMessage): string | null {
  return msg.type === 'list_reply' && msg.listId?.startsWith('acct:') ? msg.listId.slice('acct:'.length) : null
}
const reset = (s: ConversationSession): ConversationSession => ({ ...s, flowId: 'idle', flowState: 'menu', flowData: {} })

export const chequebookFlow: Flow = {
  id: 'chequebook',
  requiresAuth: true,
  async step(session: ConversationSession, msg: NormalizedMessage): Promise<FlowResult> {
    const accounts = session.accounts ?? []
    const state = session.flowState
    const btn = msg.type === 'button_reply' ? msg.buttonId : undefined

    if (state === 'start') {
      if (accounts.length === 1) return askType({ ...session, activeAccountId: accounts[0].id })
      return { session: { ...session, flowState: 'await_account' }, outbound: buildAccountList(accounts) }
    }
    if (state === 'await_account') {
      const id = selectedAccountId(msg)
      if (!id || !accounts.some(a => a.id === id)) return { session, outbound: buildAccountList(accounts) }
      return askType({ ...session, activeAccountId: id })
    }
    if (state === 'await_type') {
      if (btn !== 'type_savings' && btn !== 'type_current') return askTypePrompt(session)
      return { session: { ...session, flowData: { ...session.flowData, accountType: btn === 'type_savings' ? 'savings' : 'current' }, flowState: 'await_leaves' },
        outbound: buildButtons('How many leaves?', [{ id: 'leaves_25', title: '25' }, { id: 'leaves_50', title: '50' }, { id: 'leaves_100', title: '100' }]) }
    }
    if (state === 'await_leaves') {
      const map: Record<string, number> = { leaves_25: 25, leaves_50: 50, leaves_100: 100 }
      if (!btn || !(btn in map)) return { session, outbound: buildButtons('How many leaves?', [{ id: 'leaves_25', title: '25' }, { id: 'leaves_50', title: '50' }, { id: 'leaves_100', title: '100' }]) }
      return { session: { ...session, flowData: { ...session.flowData, leaves: map[btn] }, flowState: 'await_delivery' },
        outbound: buildButtons('Delivery method?', [{ id: 'deliv_branch', title: 'Branch pickup' }, { id: 'deliv_post', title: 'Post' }]) }
    }
    if (state === 'await_delivery') {
      if (btn !== 'deliv_branch' && btn !== 'deliv_post') return { session, outbound: buildButtons('Delivery method?', [{ id: 'deliv_branch', title: 'Branch pickup' }, { id: 'deliv_post', title: 'Post' }]) }
      const data = { ...session.flowData, delivery: btn === 'deliv_branch' ? 'branch' : 'post' }
      const summary = `Cheque Book\nAccount type: ${data.accountType}\nLeaves: ${data.leaves}\nDelivery: ${data.delivery}`
      return { session: { ...session, flowData: data, flowState: 'await_confirm' }, outbound: buildButtons(summary, [{ id: 'confirm_yes', title: 'Confirm' }, { id: 'confirm_no', title: 'Cancel' }]) }
    }
    // await_confirm
    if (btn === 'confirm_yes') {
      const { referenceNumber } = await requestsService.createRequest({
        customerId: session.customerId!, accountId: session.activeAccountId!,
        operationType: 'chequebook', data: session.flowData, channel: 'whatsapp',
      })
      return { session: reset(session), outbound: buildText(`Your cheque book request is submitted.\nReference: ${referenceNumber}`) }
    }
    if (btn === 'confirm_no') return { session: reset(session), outbound: buildText('Request cancelled. Type "menu" for options.') }
    return { session, outbound: buildButtons('Confirm this request?', [{ id: 'confirm_yes', title: 'Confirm' }, { id: 'confirm_no', title: 'Cancel' }]) }
  },
}

function askType(session: ConversationSession): FlowResult {
  return { session: { ...session, flowState: 'await_type' }, outbound: buildButtons('Account type?', [{ id: 'type_savings', title: 'Savings' }, { id: 'type_current', title: 'Current' }]) }
}
function askTypePrompt(session: ConversationSession): FlowResult {
  return { session, outbound: buildButtons('Account type?', [{ id: 'type_savings', title: 'Savings' }, { id: 'type_current', title: 'Current' }]) }
}

registerFlow(chequebookFlow)
```

- [ ] **Step 3: Create `dd.flow.ts`**

```typescript
import { Flow, FlowResult } from '../flow'
import { registerFlow } from '../flow.router'
import { ConversationSession } from '../types'
import { NormalizedMessage } from '../../whatsapp/types'
import { requestsService } from '../../requests/requests.service'
import { buildText, buildButtons, buildAccountList } from '../message.builder'

function selectedAccountId(msg: NormalizedMessage): string | null {
  return msg.type === 'list_reply' && msg.listId?.startsWith('acct:') ? msg.listId.slice('acct:'.length) : null
}
const reset = (s: ConversationSession): ConversationSession => ({ ...s, flowId: 'idle', flowState: 'menu', flowData: {} })
const confirmButtons = () => buildButtons('Confirm this request?', [{ id: 'confirm_yes', title: 'Confirm' }, { id: 'confirm_no', title: 'Cancel' }])

export const ddFlow: Flow = {
  id: 'dd',
  requiresAuth: true,
  async step(session: ConversationSession, msg: NormalizedMessage): Promise<FlowResult> {
    const accounts = session.accounts ?? []
    const state = session.flowState

    if (state === 'start') {
      if (accounts.length === 1) return { session: { ...session, activeAccountId: accounts[0].id, flowState: 'await_amount' }, outbound: buildText('Enter the DD amount:') }
      return { session: { ...session, flowState: 'await_account' }, outbound: buildAccountList(accounts) }
    }
    if (state === 'await_account') {
      const id = selectedAccountId(msg)
      if (!id || !accounts.some(a => a.id === id)) return { session, outbound: buildAccountList(accounts) }
      return { session: { ...session, activeAccountId: id, flowState: 'await_amount' }, outbound: buildText('Enter the DD amount:') }
    }
    if (state === 'await_amount') {
      const amount = Number((msg.text ?? '').trim())
      if (!Number.isFinite(amount) || amount <= 0) return { session, outbound: buildText('Please enter a valid amount:') }
      return { session: { ...session, flowData: { amount }, flowState: 'await_payee' }, outbound: buildText('Payee name?') }
    }
    if (state === 'await_payee') {
      const payee = (msg.text ?? '').trim()
      if (!payee) return { session, outbound: buildText('Please enter the payee name:') }
      return { session: { ...session, flowData: { ...session.flowData, payee }, flowState: 'await_branch' }, outbound: buildText('Payable at which branch/location?') }
    }
    if (state === 'await_branch') {
      const branch = (msg.text ?? '').trim()
      if (!branch) return { session, outbound: buildText('Please enter the branch/location:') }
      const data = { ...session.flowData, branch }
      const summary = `Demand Draft\nAmount: ${data.amount}\nPayee: ${data.payee}\nPayable at: ${data.branch}`
      return { session: { ...session, flowData: data, flowState: 'await_confirm' }, outbound: buildButtons(summary, [{ id: 'confirm_yes', title: 'Confirm' }, { id: 'confirm_no', title: 'Cancel' }]) }
    }
    // await_confirm
    if (msg.type === 'button_reply' && msg.buttonId === 'confirm_yes') {
      const { referenceNumber } = await requestsService.createRequest({
        customerId: session.customerId!, accountId: session.activeAccountId!,
        operationType: 'dd', data: session.flowData, channel: 'whatsapp',
      })
      return { session: reset(session), outbound: buildText(`Your demand draft request is submitted.\nReference: ${referenceNumber}`) }
    }
    if (msg.type === 'button_reply' && msg.buttonId === 'confirm_no') return { session: reset(session), outbound: buildText('Request cancelled. Type "menu" for options.') }
    return { session, outbound: confirmButtons() }
  },
}

registerFlow(ddFlow)
```

- [ ] **Step 4: Create `stop-cheque.flow.ts`**

```typescript
import { Flow, FlowResult } from '../flow'
import { registerFlow } from '../flow.router'
import { ConversationSession } from '../types'
import { NormalizedMessage } from '../../whatsapp/types'
import { requestsService } from '../../requests/requests.service'
import { buildText, buildButtons, buildAccountList } from '../message.builder'

function selectedAccountId(msg: NormalizedMessage): string | null {
  return msg.type === 'list_reply' && msg.listId?.startsWith('acct:') ? msg.listId.slice('acct:'.length) : null
}
const reset = (s: ConversationSession): ConversationSession => ({ ...s, flowId: 'idle', flowState: 'menu', flowData: {} })
const reasonButtons = () => buildButtons('Reason?', [{ id: 'reason_lost', title: 'Lost' }, { id: 'reason_stolen', title: 'Stolen' }, { id: 'reason_stopped', title: 'Payment stopped' }])

export const stopChequeFlow: Flow = {
  id: 'stop_cheque',
  requiresAuth: true,
  async step(session: ConversationSession, msg: NormalizedMessage): Promise<FlowResult> {
    const accounts = session.accounts ?? []
    const state = session.flowState
    const btn = msg.type === 'button_reply' ? msg.buttonId : undefined

    if (state === 'start') {
      if (accounts.length === 1) return { session: { ...session, activeAccountId: accounts[0].id, flowState: 'await_cheque_num' }, outbound: buildText('Enter the cheque number to stop:') }
      return { session: { ...session, flowState: 'await_account' }, outbound: buildAccountList(accounts) }
    }
    if (state === 'await_account') {
      const id = selectedAccountId(msg)
      if (!id || !accounts.some(a => a.id === id)) return { session, outbound: buildAccountList(accounts) }
      return { session: { ...session, activeAccountId: id, flowState: 'await_cheque_num' }, outbound: buildText('Enter the cheque number to stop:') }
    }
    if (state === 'await_cheque_num') {
      const chequeNumber = (msg.text ?? '').trim()
      if (!/^\d+$/.test(chequeNumber)) return { session, outbound: buildText('Please enter a valid cheque number (digits only):') }
      return { session: { ...session, flowData: { chequeNumber }, flowState: 'await_reason' }, outbound: reasonButtons() }
    }
    if (state === 'await_reason') {
      const map: Record<string, string> = { reason_lost: 'lost', reason_stolen: 'stolen', reason_stopped: 'payment_stopped' }
      if (!btn || !(btn in map)) return { session, outbound: reasonButtons() }
      const data = { ...session.flowData, reason: map[btn] }
      const summary = `Stop Cheque\nCheque #: ${data.chequeNumber}\nReason: ${data.reason}`
      return { session: { ...session, flowData: data, flowState: 'await_confirm' }, outbound: buildButtons(summary, [{ id: 'confirm_yes', title: 'Confirm' }, { id: 'confirm_no', title: 'Cancel' }]) }
    }
    // await_confirm
    if (btn === 'confirm_yes') {
      const { referenceNumber } = await requestsService.createRequest({
        customerId: session.customerId!, accountId: session.activeAccountId!,
        operationType: 'stop_cheque', data: session.flowData, channel: 'whatsapp',
      })
      return { session: reset(session), outbound: buildText(`Your stop-cheque request is submitted.\nReference: ${referenceNumber}`) }
    }
    if (btn === 'confirm_no') return { session: reset(session), outbound: buildText('Request cancelled. Type "menu" for options.') }
    return { session, outbound: buildButtons('Confirm this request?', [{ id: 'confirm_yes', title: 'Confirm' }, { id: 'confirm_no', title: 'Cancel' }]) }
  },
}

registerFlow(stopChequeFlow)
```

- [ ] **Step 5: Add service-request flow imports to `flow.router.ts`**

Append below the banking-flow imports:

```typescript
import './flows/withdrawal.flow'
import './flows/chequebook.flow'
import './flows/dd.flow'
import './flows/stop-cheque.flow'
```

- [ ] **Step 6: Write `tests/api/conversation/flows/withdrawal.flow.test.ts`**

```typescript
jest.mock('redis', () => {
  const store: Record<string, string> = {}
  const client = {
    connect: jest.fn().mockResolvedValue(undefined),
    get: jest.fn(async (k: string) => store[k] ?? null),
    set: jest.fn(async (k: string, v: string) => { store[k] = v; return 'OK' }),
    del: jest.fn(async (k: string) => { delete store[k]; return 1 }),
    ttl: jest.fn(async () => 60),
    incr: jest.fn(async (k: string) => { const n = parseInt(store[k] ?? '0', 10) + 1; store[k] = String(n); return n }),
    expire: jest.fn().mockResolvedValue(1),
  }
  return { createClient: jest.fn(() => client) }
})
jest.mock('../../../../apps/api/src/db/pool', () => ({
  db: { query: jest.fn().mockResolvedValue({ rows: [{ id: 'req-1' }] }) },
}))

import { withdrawalFlow } from '../../../../apps/api/src/modules/conversation/flows/withdrawal.flow'
import { ConversationSession } from '../../../../apps/api/src/modules/conversation/types'

function singleAccountSession(): ConversationSession {
  return {
    mobile: '919999999999', customerId: 'CUST001', jwtToken: 'token',
    accounts: [{ id: 'ACC001', customerId: 'CUST001', type: 'savings', currency: 'INR', balance: 1, availableBalance: 1, status: 'active', productName: 'Savings' }],
    flowId: 'withdrawal', flowState: 'start', flowData: {},
  }
}
const m = (text: string, type: 'text' | 'button_reply' = 'text', buttonId?: string) => ({ from: '91', messageId: 'm', type, text, buttonId, timestamp: 0 } as any)

describe('withdrawalFlow', () => {
  it('collects details and creates a request on confirm', async () => {
    let res = await withdrawalFlow.step(singleAccountSession(), m(''))
    expect(res.session.flowState).toBe('await_amount')
    res = await withdrawalFlow.step(res.session, m('5000'))
    expect(res.session.flowState).toBe('await_branch')
    res = await withdrawalFlow.step(res.session, m('MG Road'))
    expect(res.session.flowState).toBe('await_slot')
    res = await withdrawalFlow.step(res.session, m('25/06/2026 11:00'))
    expect(res.session.flowState).toBe('await_confirm')
    expect(res.outbound?.kind).toBe('buttons')
    res = await withdrawalFlow.step(res.session, m('', 'button_reply', 'confirm_yes'))
    expect(res.outbound?.kind).toBe('text')
    if (res.outbound?.kind === 'text') expect(res.outbound.body).toMatch(/SB-\d{8}-\d{5}/)
    expect(res.session.flowId).toBe('idle')
  })

  it('cancels on the No button', async () => {
    const s = { ...singleAccountSession(), flowState: 'await_confirm', activeAccountId: 'ACC001', flowData: { amount: 5000, branch: 'X', slot: 'Y' } }
    const res = await withdrawalFlow.step(s, m('', 'button_reply', 'confirm_no'))
    if (res.outbound?.kind === 'text') expect(res.outbound.body).toMatch(/cancelled/i)
    expect(res.session.flowId).toBe('idle')
  })

  it('rejects an invalid amount', async () => {
    const s = { ...singleAccountSession(), flowState: 'await_amount', activeAccountId: 'ACC001' }
    const res = await withdrawalFlow.step(s, m('abc'))
    expect(res.session.flowState).toBe('await_amount')
  })
})
```

- [ ] **Step 7: Write `tests/api/conversation/flows/stop-cheque.flow.test.ts`**

```typescript
jest.mock('redis', () => {
  const store: Record<string, string> = {}
  const client = {
    connect: jest.fn().mockResolvedValue(undefined),
    get: jest.fn(async (k: string) => store[k] ?? null),
    set: jest.fn(async (k: string, v: string) => { store[k] = v; return 'OK' }),
    del: jest.fn(async (k: string) => { delete store[k]; return 1 }),
    ttl: jest.fn(async () => 60),
    incr: jest.fn(async (k: string) => { const n = parseInt(store[k] ?? '0', 10) + 1; store[k] = String(n); return n }),
    expire: jest.fn().mockResolvedValue(1),
  }
  return { createClient: jest.fn(() => client) }
})
jest.mock('../../../../apps/api/src/db/pool', () => ({
  db: { query: jest.fn().mockResolvedValue({ rows: [{ id: 'req-1' }] }) },
}))

import { stopChequeFlow } from '../../../../apps/api/src/modules/conversation/flows/stop-cheque.flow'
import { ConversationSession } from '../../../../apps/api/src/modules/conversation/types'

function singleAccountSession(): ConversationSession {
  return {
    mobile: '919999999999', customerId: 'CUST001', jwtToken: 'token',
    accounts: [{ id: 'ACC001', customerId: 'CUST001', type: 'savings', currency: 'INR', balance: 1, availableBalance: 1, status: 'active', productName: 'Savings' }],
    flowId: 'stop_cheque', flowState: 'start', flowData: {},
  }
}
const m = (text: string, type: 'text' | 'button_reply' = 'text', buttonId?: string) => ({ from: '91', messageId: 'm', type, text, buttonId, timestamp: 0 } as any)

describe('stopChequeFlow', () => {
  it('collects cheque number + reason and creates a request', async () => {
    let res = await stopChequeFlow.step(singleAccountSession(), m(''))
    expect(res.session.flowState).toBe('await_cheque_num')
    res = await stopChequeFlow.step(res.session, m('123456'))
    expect(res.session.flowState).toBe('await_reason')
    expect(res.outbound?.kind).toBe('buttons')
    res = await stopChequeFlow.step(res.session, m('', 'button_reply', 'reason_lost'))
    expect(res.session.flowState).toBe('await_confirm')
    res = await stopChequeFlow.step(res.session, m('', 'button_reply', 'confirm_yes'))
    if (res.outbound?.kind === 'text') expect(res.outbound.body).toMatch(/SB-\d{8}-\d{5}/)
    expect(res.session.flowId).toBe('idle')
  })

  it('rejects a non-numeric cheque number', async () => {
    const s = { ...singleAccountSession(), flowState: 'await_cheque_num', activeAccountId: 'ACC001' }
    const res = await stopChequeFlow.step(s, m('abc'))
    expect(res.session.flowState).toBe('await_cheque_num')
  })
})
```

- [ ] **Step 8: Run full conversation suite + full project suite + tsc**

```bash
cd apps/api && npx jest --no-coverage && npx tsc --noEmit
```

Expected: PASS — all suites (Phase 1 + Phase 2); `tsc` clean.

- [ ] **Step 9: Commit**

```bash
git add apps/api/src/modules/conversation/flows/ apps/api/src/modules/conversation/flow.router.ts tests/api/conversation/flows/withdrawal.flow.test.ts tests/api/conversation/flows/stop-cheque.flow.test.ts
git commit -m "feat: WhatsApp service-request flows — withdrawal, chequebook, DD, stop-cheque"
```

---

## Task 9: End-to-End Docker Compose Verify

**Files:** No new files — integration verification only.

- [ ] **Step 1: Add the new env vars to `.env`**

```bash
# Append to the existing .env (created in Phase 1):
#   WHATSAPP_PHONE_NUMBER_ID, WHATSAPP_ACCESS_TOKEN, WHATSAPP_VERIFY_TOKEN,
#   WHATSAPP_WEBHOOK_SECRET, BANK_NAME
# For a local mock-mode run, any non-empty placeholder values are fine for the WhatsApp vars.
```

Set at minimum:
```
WHATSAPP_PHONE_NUMBER_ID=local-test
WHATSAPP_ACCESS_TOKEN=local-test
WHATSAPP_VERIFY_TOKEN=local-verify
WHATSAPP_WEBHOOK_SECRET=local-secret
BANK_NAME=SmartBranch Demo Bank
```

- [ ] **Step 2: Rebuild and start the stack**

```bash
docker compose up --build -d
```

Expected: all containers `Up` (`docker compose ps`).

- [ ] **Step 3: Run Flyway migrations (now includes V4)**

```bash
docker compose run --rm flyway
```

Expected: `Successfully applied 1 migration` (V4) or `4 migrations` on a fresh DB.

- [ ] **Step 4: Verify the webhook GET challenge**

```bash
curl "http://localhost/webhook/whatsapp?hub.mode=subscribe&hub.verify_token=local-verify&hub.challenge=PING"
```

Expected: `PING`.

- [ ] **Step 5: Verify HMAC rejection on POST**

```bash
curl -i -X POST http://localhost/webhook/whatsapp \
  -H 'Content-Type: application/json' \
  -H 'X-Hub-Signature-256: sha256=deadbeef' \
  -d '{"entry":[]}'
```

Expected: `HTTP/1.1 401`.

- [ ] **Step 6: Verify a correctly-signed inbound message is accepted (200)**

```bash
BODY='{"entry":[{"changes":[{"value":{"messages":[{"from":"919999999999","id":"wamid.1","timestamp":"1700000000","type":"text","text":{"body":"hi"}}]}}]}]}'
SIG=$(printf '%s' "$BODY" | openssl dgst -sha256 -hmac "local-secret" | sed 's/^.* //')
curl -i -X POST http://localhost/webhook/whatsapp \
  -H 'Content-Type: application/json' \
  -H "X-Hub-Signature-256: sha256=$SIG" \
  -d "$BODY"
```

Expected: `HTTP/1.1 200`. The API logs show a conversation-handling attempt (the outbound send to Meta will fail against placeholder credentials — expected in local mock mode; the 200 ack is what matters).

- [ ] **Step 7: Verify a service request via REST + status check**

```bash
# Reuse the Phase 1 OTP→token flow to get $TOKEN (see Phase 1 Task 11), then:
REF=$(curl -s -X POST http://localhost/api/v1/requests/withdrawal \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"accountId":"ACC001","amount":5000,"branch":"MG Road","slot":"25/06/2026 11:00"}')
echo "$REF"   # expect {"referenceNumber":"SB-...","requestId":"..."}

ID=$(echo "$REF" | jq -r '.requestId')
curl -s http://localhost/api/v1/requests/$ID -H "Authorization: Bearer $TOKEN"
```

Expected: creation returns `{ referenceNumber, requestId }`; the GET returns the request with `status: "pending"`.

- [ ] **Step 8: Verify a PDF statement via REST**

```bash
curl -s "http://localhost/api/v1/accounts/ACC001/statement?from=2026-01-01&to=2026-01-31&format=pdf" \
  -H "Authorization: Bearer $TOKEN" -o /tmp/statement.pdf
file /tmp/statement.pdf
```

Expected: `/tmp/statement.pdf: PDF document, ...`.

- [ ] **Step 9: Commit verification notes**

```bash
git add -A
git commit -m "chore: verify Phase 2 stack end-to-end — WhatsApp webhook, service requests, PDF statement" --allow-empty
```

---

## Self-Review

**Spec coverage check (spec §1–§9):**

| Spec requirement | Covered by task |
|---|---|
| WhatsApp webhook receiver (Meta Cloud API) + GET challenge | Task 5 |
| HMAC-SHA256 verification on raw body | Task 5 (verifyWebhookSignature; app.ts raw body) |
| WhatsAppAdapter interface (BSP-ready) | Task 5 |
| MetaCloudAdapter implementation | Task 5 |
| Conversation Engine (FSM, Redis session, 30-min TTL) | Task 6 |
| Auth gate (pendingFlowId, OTP reuse, resume) | Task 6 (engine + auth.flow) |
| Main menu (list, two sections) | Task 6 (message.builder) |
| balance / mini-statement flows | Task 7 |
| full-statement flow (date parse, 90-day cap, PDF) | Task 7 |
| fd-enquiry / loan-summary flows | Task 7 |
| withdrawal / chequebook / dd / stop-cheque flows | Task 8 |
| Service requests table + ref number (Redis INCR) | Task 3 |
| createRequest validation (ownership, type, fields) + audit | Task 3, Task 4 (router field checks) |
| getFDSummary / getLoanSummary on CBSAdapter + Mock + Flexcube | Task 1 |
| FD / loan REST endpoints | Task 4 |
| Service request REST endpoints + GET status | Task 4 |
| PDF statement generation (pdfmake, in-memory) | Task 2 |
| PDF delivery via WhatsApp | Task 7 (full-statement → buildDocument → sendDocument) |
| PDF delivery via REST (`?format=pdf`) | Task 4 |
| New env vars (WHATSAPP_*, BANK_NAME), fail-fast | Task 4 (BANK_NAME), Task 5 (WHATSAPP_*) |
| Rate limiting applies to webhook | Inherited — global limiter in app.ts covers `/` (Phase 1 Task 9) |
| Tests: meta-cloud-adapter, engine, flows, requests, pdf | Tasks 2,3,5,6,7,8 |
| E2E Docker verify | Task 9 |

**Placeholder scan:** No `TODO`/`TBD`/"handle edge cases" left; every code step contains full source and every test step contains assertions.

**Type consistency:** `FDSummary`/`LoanSummary` defined once (Task 1) and reused in banking.service, flows, flexcube reader. `OutboundMessage`/`NormalizedMessage` defined once (Task 5 types.ts) and consumed by builder, flows, engine, adapter. `Flow`/`FlowResult`/`ENTER` defined once (Task 6 flow.ts). `OperationType` defined once (Task 3) and reused by requests.router (Task 4). `createRequest` input/return shape identical across requests.service, requests.router, and all four service-request flows.

**Gaps identified and closed during review:**
1. The loan "no loan found" path needed `bankingService.getLoanSummary` to map the adapter's plain `Error` to a 404 — documented as an adjustment in Task 7 Step 5.
2. `WHATSAPP_*` + `BANK_NAME` test env defaults must exist before any test imports `config` — added to `jest.config.ts` in Task 4 (BANK_NAME) and Task 5 (WHATSAPP_*).
3. Flow self-registration requires explicit imports in `flow.router.ts` so registration runs at startup — added in Task 7 Step 6 and Task 8 Step 5.
4. The engine's menu-selection and post-auth resume both rely on the `outbound: null` re-dispatch convention with a loop guard — defined explicitly in Task 6 (flow.ts `ENTER`, engine loop).
