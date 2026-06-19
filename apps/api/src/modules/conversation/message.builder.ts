import { OutboundMessage, Button, ListSection } from '../whatsapp/types'
import { maskAccount } from '../../shared/logger'
import { Account } from '../../shared/types'

export function buildText(body: string): OutboundMessage { return { kind: 'text', body } }
export function buildButtons(body: string, buttons: Button[]): OutboundMessage { return { kind: 'buttons', body, buttons } }
export function buildList(header: string, body: string, button: string, sections: ListSection[]): OutboundMessage {
  return { kind: 'list', header, body, button, sections }
}
export function buildDocument(buffer: Buffer, filename: string, caption?: string): OutboundMessage {
  return { kind: 'document', buffer, filename, caption }
}

export function buildMainMenu(): OutboundMessage {
  return buildList('SmartBranch Banking', 'Welcome! How can I help you today?', 'View Options', [
    {
      title: 'Banking',
      rows: [
        { id: 'menu_balance', title: 'Account Balance' },
        { id: 'menu_mini_statement', title: 'Mini Statement' },
        { id: 'menu_full_statement', title: 'Full Statement (PDF)' },
        { id: 'menu_fd', title: 'Fixed Deposit Enquiry' },
        { id: 'menu_loan', title: 'Loan Summary' },
      ],
    },
    { title: 'Onboarding', rows: [ { id: 'menu_open_account', title: 'Open an Account' } ] },
    {
      title: 'Service Requests',
      rows: [
        { id: 'menu_withdrawal', title: 'Cash Withdrawal' },
        { id: 'menu_chequebook', title: 'Cheque Book Request' },
        { id: 'menu_dd', title: 'Demand Draft' },
        { id: 'menu_stop_cheque', title: 'Stop Cheque' },
      ],
    },
  ])
}

export function buildAccountList(accounts: Account[]): OutboundMessage {
  return buildList('Select Account', 'Choose an account:', 'Accounts', [
    {
      title: 'Your Accounts',
      rows: accounts.map(a => ({ id: `acct:${a.id}`, title: maskAccount(a.id), description: a.productName })),
    },
  ])
}
