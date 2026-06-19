import { Flow, FlowResult } from '../flow'
import { registerFlow } from '../flow.router'
import { ConversationSession } from '../types'
import { NormalizedMessage } from '../../whatsapp/types'
import { requestsService } from '../../requests/requests.service'
import { buildText, buildButtons, buildAccountList } from '../message.builder'

function selectedAccountId(msg: NormalizedMessage): string | null {
  return msg.type === 'list_reply' && msg.listId?.startsWith('acct:') ? msg.listId.slice('acct:'.length) : null
}
const reset = (s: ConversationSession): ConversationSession => ({ ...s, flowId: 'idle', flowState: 'menu', flowData: {}, activeAccountId: undefined })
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
      const data: Record<string, unknown> = { ...session.flowData, reason: map[btn] }
      const summary = `Stop Cheque\nCheque #: ${data['chequeNumber']}\nReason: ${data['reason']}`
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
