import { Flow, FlowResult } from '../flow'
import { ConversationSession, FlowId } from '../types'
import { NormalizedMessage } from '../../whatsapp/types'
import { buildMainMenu } from '../message.builder'

const MENU_MAP: Record<string, FlowId> = {
  menu_balance: 'balance',
  menu_mini_statement: 'mini_statement',
  menu_full_statement: 'full_statement',
  menu_fd: 'fd_enquiry',
  menu_loan: 'loan_summary',
  menu_withdrawal: 'withdrawal',
  menu_chequebook: 'chequebook',
  menu_dd: 'dd',
  menu_stop_cheque: 'stop_cheque',
  menu_open_account: 'onboarding',
}

export const idleFlow: Flow = {
  id: 'idle',
  requiresAuth: false,
  async step(session: ConversationSession, msg: NormalizedMessage): Promise<FlowResult> {
    if (msg.type === 'list_reply' && msg.listId && MENU_MAP[msg.listId]) {
      const target = MENU_MAP[msg.listId]
      // Re-dispatch into the selected flow at its 'start' state.
      return { session: { ...session, flowId: target, flowState: 'start', flowData: {} }, outbound: null }
    }
    return { session: { ...session, flowId: 'idle', flowState: 'menu' }, outbound: buildMainMenu() }
  },
}
