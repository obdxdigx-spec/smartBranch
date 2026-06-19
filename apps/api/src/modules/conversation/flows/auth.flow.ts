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
