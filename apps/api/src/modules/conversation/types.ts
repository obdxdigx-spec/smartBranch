import { Account } from '../../shared/types'

export type FlowId =
  | 'idle' | 'auth'
  | 'balance' | 'mini_statement' | 'full_statement'
  | 'withdrawal' | 'chequebook' | 'dd' | 'stop_cheque'
  | 'fd_enquiry' | 'loan_summary'
  | 'onboarding'

export interface ConversationSession {
  mobile: string
  customerId?: string
  jwtToken?: string
  accounts?: Account[]
  activeAccountId?: string
  flowId: FlowId
  flowState: string
  flowData: Record<string, unknown>
  pendingFlowId?: FlowId
}

export function createIdleSession(mobile: string): ConversationSession {
  return { mobile, flowId: 'idle', flowState: 'menu', flowData: {} }
}
