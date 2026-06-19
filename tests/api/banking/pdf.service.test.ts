import { generateStatementPdf } from '../../../apps/api/src/modules/banking/pdf.service'
import { Account, Transaction } from '../../../apps/api/src/shared/types'

const account: Account = {
  id: 'ACC001', customerId: 'CUST001', type: 'savings', currency: 'INR',
  balance: 125000.5, availableBalance: 120000.5, status: 'active',
  productName: 'Regular Savings Account',
}

const txns: Transaction[] = [
  { id: 'T1', date: '2026-01-02', description: 'NEFT Credit', amount: 10000, type: 'credit', balance: 135000.5, reference: 'R1' },
  { id: 'T2', date: '2026-01-05', description: 'ATM Withdrawal', amount: 5000, type: 'debit', balance: 130000.5, reference: 'R2' },
]

describe('generateStatementPdf', () => {
  it('returns a non-empty Buffer starting with the PDF magic bytes', async () => {
    const buf = await generateStatementPdf(account, txns, '2026-01-01', '2026-01-31', 'Test Bank')
    expect(Buffer.isBuffer(buf)).toBe(true)
    expect(buf.length).toBeGreaterThan(0)
    expect(buf.subarray(0, 5).toString('latin1')).toBe('%PDF-')
  })

  it('produces a larger document when there are more transactions', async () => {
    const few = await generateStatementPdf(account, txns.slice(0, 1), '2026-01-01', '2026-01-31', 'Test Bank')
    const many = await generateStatementPdf(account, [...txns, ...txns, ...txns], '2026-01-01', '2026-01-31', 'Test Bank')
    expect(many.length).toBeGreaterThan(few.length)
  })
})
