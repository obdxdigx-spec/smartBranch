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

function isoDaysAgo(days: number): string {
  const d = new Date(); d.setUTCDate(d.getUTCDate() - days); return d.toISOString().slice(0, 10)
}

async function showMini(session: ConversationSession, accountId: string): Promise<FlowResult> {
  const txns = await bankingService.getStatement(session.customerId!, { accountId, from: isoDaysAgo(90), to: new Date().toISOString().slice(0, 10) })
  const last5 = txns.slice(0, 5)
  const lines = last5.length
    ? last5.map(t => `${t.date}  ${t.type === 'credit' ? '+' : '-'}${t.amount.toFixed(2)}  ${t.description}`).join('\n')
    : 'No recent transactions.'
  return { session: { ...session, flowId: 'idle', flowState: 'menu', flowData: {} },
    outbound: buildText(`Mini Statement — ${maskAccount(accountId)}\n\n${lines}`) }
}

export const miniStatementFlow: Flow = {
  id: 'mini_statement',
  requiresAuth: true,
  async step(session: ConversationSession, msg: NormalizedMessage): Promise<FlowResult> {
    const accounts = session.accounts ?? []
    if (session.flowState === 'start') {
      if (accounts.length === 0) return { session: { ...session, flowId: 'idle', flowState: 'menu' }, outbound: buildText('No accounts found.') }
      if (accounts.length === 1) return showMini(session, accounts[0].id)
      return { session: { ...session, flowState: 'await_account' }, outbound: buildAccountList(accounts) }
    }
    const id = selectedAccountId(msg)
    if (!id || !accounts.some(a => a.id === id)) return { session, outbound: buildAccountList(accounts) }
    return showMini(session, id)
  },
}

registerFlow(miniStatementFlow)
