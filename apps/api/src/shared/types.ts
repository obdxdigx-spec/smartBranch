export interface Account {
  id: string
  customerId: string
  type: 'savings' | 'current' | 'fd' | 'loan'
  currency: string
  balance: number
  availableBalance: number
  status: 'active' | 'dormant' | 'closed'
  productName: string
}

export interface Transaction {
  id: string
  date: string          // ISO date string
  description: string
  amount: number
  type: 'credit' | 'debit'
  balance: number
  reference: string
}

export interface StatementRequest {
  accountId: string
  from: string          // ISO date YYYY-MM-DD
  to: string            // ISO date YYYY-MM-DD
}

export interface AuthenticatedRequest extends Express.Request {
  customerId: string
  sessionId: string
}
