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
