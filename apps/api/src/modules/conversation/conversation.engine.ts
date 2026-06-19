import { OutboundMessage, NormalizedMessage } from '../whatsapp/types'
import { ConversationSession, createIdleSession } from './types'
import { Flow, FlowResult, ENTER } from './flow'
import { getFlow } from './flow.router'
import { sessionService } from './session.service'
import { otpService } from '../auth/otp.service'
import { authService } from '../auth/auth.service'
import { buildMainMenu, buildText } from './message.builder'
import { AppError } from '../../shared/errors'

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
    try {
      await otpService.generate(session.mobile)
    } catch (err) {
      const message = err instanceof AppError ? err.message : 'Unable to send a one-time password right now. Please try again later.'
      return { session: { ...session, flowId: 'idle', flowState: 'menu', flowData: {}, pendingFlowId: undefined }, outbound: buildText(message) }
    }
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
      session = { ...session, flowId: 'idle', flowState: 'menu', flowData: {}, pendingFlowId: undefined }
      await sessionService.save(session)   // refresh TTL
      return buildMainMenu()
    }

    let result = await dispatch(session, msg)
    let guard = 0
    // bounded re-dispatch: menu-select→flow and auth→resume are each one hop; 6 is ample headroom
    while (result.outbound === null && guard++ < 6) {
      result = await dispatch(result.session, ENTER)
    }

    await sessionService.save(result.session)   // refresh TTL
    return result.outbound ?? buildText('Something went wrong. Type "menu" to start again.')
  },
}
