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
      const data: Record<string, unknown> = { ...session.flowData, delivery: btn === 'deliv_branch' ? 'branch' : 'post' }
      const summary = `Cheque Book\nAccount type: ${data['accountType']}\nLeaves: ${data['leaves']}\nDelivery: ${data['delivery']}`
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
