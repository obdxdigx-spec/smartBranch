import { Flow, FlowResult } from '../flow'
import { registerFlow } from '../flow.router'
import { ConversationSession } from '../types'
import { NormalizedMessage } from '../../whatsapp/types'
import { bankingService } from '../../banking/banking.service'
import { createAdapter } from '../../../adapters/cbs/adapter.factory'
import { generateStatementPdf } from '../../banking/pdf.service'
import { config } from '../../../config'
import { buildText, buildAccountList, buildDocument } from '../message.builder'

function selectedAccountId(msg: NormalizedMessage): string | null {
  return msg.type === 'list_reply' && msg.listId?.startsWith('acct:') ? msg.listId.slice('acct:'.length) : null
}

function parseDate(input: string): string | null {
  const m = input.trim().match(/^(\d{2})\/(\d{2})\/(\d{4})$/)
  if (!m) return null
  const iso = `${m[3]}-${m[2]}-${m[1]}`
  const d = new Date(iso)
  return isNaN(d.getTime()) ? null : iso
}

function daysBetween(from: string, to: string): number {
  return (new Date(to).getTime() - new Date(from).getTime()) / (1000 * 60 * 60 * 24)
}

export const fullStatementFlow: Flow = {
  id: 'full_statement',
  requiresAuth: true,
  async step(session: ConversationSession, msg: NormalizedMessage): Promise<FlowResult> {
    const accounts = session.accounts ?? []
    const state = session.flowState

    if (state === 'start') {
      if (accounts.length === 0) return { session: { ...session, flowId: 'idle', flowState: 'menu' }, outbound: buildText('No accounts found.') }
      if (accounts.length === 1) {
        return { session: { ...session, activeAccountId: accounts[0].id, flowState: 'await_from' }, outbound: buildText('Enter the start date (DD/MM/YYYY):') }
      }
      return { session: { ...session, flowState: 'await_account' }, outbound: buildAccountList(accounts) }
    }

    if (state === 'await_account') {
      const id = selectedAccountId(msg)
      if (!id || !accounts.some(a => a.id === id)) return { session, outbound: buildAccountList(accounts) }
      return { session: { ...session, activeAccountId: id, flowState: 'await_from' }, outbound: buildText('Enter the start date (DD/MM/YYYY):') }
    }

    if (state === 'await_from') {
      const iso = msg.type === 'text' ? parseDate(msg.text ?? '') : null
      if (!iso) return { session, outbound: buildText('Invalid date. Please enter the start date as DD/MM/YYYY:') }
      return { session: { ...session, flowData: { from: iso }, flowState: 'await_to' }, outbound: buildText('Enter the end date (DD/MM/YYYY):') }
    }

    // await_to
    const toIso = msg.type === 'text' ? parseDate(msg.text ?? '') : null
    if (!toIso) return { session, outbound: buildText('Invalid date. Please enter the end date as DD/MM/YYYY:') }
    const from = session.flowData.from as string
    if (daysBetween(from, toIso) < 0) return { session, outbound: buildText('End date must be after the start date. Enter the end date (DD/MM/YYYY):') }
    if (daysBetween(from, toIso) > 90) return { session, outbound: buildText('Statement range cannot exceed 90 days. Enter a closer end date (DD/MM/YYYY):') }

    const accountId = session.activeAccountId!
    const txns = await bankingService.getStatement(session.customerId!, { accountId, from, to: toIso })
    const account = await createAdapter().getAccountDetails(accountId)
    const pdf = await generateStatementPdf(account, txns, from, toIso, config.bankName)
    return {
      session: { ...session, flowId: 'idle', flowState: 'menu', flowData: {}, activeAccountId: undefined },
      outbound: buildDocument(pdf, `statement-${from}-${toIso}.pdf`, 'Your account statement'),
    }
  },
}

registerFlow(fullStatementFlow)
