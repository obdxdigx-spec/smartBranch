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
