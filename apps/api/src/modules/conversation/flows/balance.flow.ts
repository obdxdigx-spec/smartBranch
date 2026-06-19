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
