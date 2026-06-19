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
      const data: Record<string, unknown> = { ...session.flowData, branch }
      const summary = `Demand Draft\nAmount: ${data['amount']}\nPayee: ${data['payee']}\nPayable at: ${data['branch']}`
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
