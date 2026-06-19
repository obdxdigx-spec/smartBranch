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
const reset = (s: ConversationSession): ConversationSession => ({ ...s, flowId: 'idle', flowState: 'menu', flowData: {}, activeAccountId: undefined })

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
      const data: Record<string, unknown> = { ...session.flowData, slot }
      const summary = `Cash Withdrawal\nAmount: ${data['amount']}\nBranch: ${data['branch']}\nSlot: ${data['slot']}`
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
