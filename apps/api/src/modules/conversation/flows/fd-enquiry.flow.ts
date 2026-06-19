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
