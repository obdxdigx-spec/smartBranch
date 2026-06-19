import PdfPrinter from 'pdfmake'
import type { TDocumentDefinitions } from 'pdfmake/interfaces'
import { Account, Transaction } from '../../shared/types'
import { maskAccount } from '../../shared/logger'

// Standard PDF-14 fonts are recognised by name — no font files required.
const printer = new PdfPrinter({
  Helvetica: {
    normal: 'Helvetica',
    bold: 'Helvetica-Bold',
    italics: 'Helvetica-Oblique',
    bolditalics: 'Helvetica-BoldOblique',
  },
})

function fmtDate(iso: string): string {
  const [y, m, d] = iso.split('-')
  return `${d}/${m}/${y}`
}

function fmtAmount(n: number): string {
  return n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

export function generateStatementPdf(
  account: Account,
  transactions: Transaction[],
  from: string,
  to: string,
  bankName: string,
): Promise<Buffer> {
  const tableBody: any[] = [
    [
      { text: 'Date', bold: true },
      { text: 'Description', bold: true },
      { text: 'Debit', bold: true, alignment: 'right' },
      { text: 'Credit', bold: true, alignment: 'right' },
      { text: 'Balance', bold: true, alignment: 'right' },
    ],
    ...transactions.map(t => [
      fmtDate(t.date),
      t.description,
      { text: t.type === 'debit' ? fmtAmount(t.amount) : '', alignment: 'right' },
      { text: t.type === 'credit' ? fmtAmount(t.amount) : '', alignment: 'right' },
      { text: fmtAmount(t.balance), alignment: 'right' },
    ]),
  ]

  const docDef: TDocumentDefinitions = {
    defaultStyle: { font: 'Helvetica', fontSize: 10 },
    content: [
      { text: bankName, fontSize: 16, bold: true },
      { text: 'Account Statement', fontSize: 13, margin: [0, 2, 0, 10] },
      { text: `Account: ${maskAccount(account.id)}` },
      { text: `Type: ${account.productName} (${account.currency})` },
      { text: `From ${fmtDate(from)} to ${fmtDate(to)}`, margin: [0, 0, 0, 10] },
      {
        table: { headerRows: 1, widths: ['auto', '*', 'auto', 'auto', 'auto'], body: tableBody },
        layout: 'lightHorizontalLines',
      },
    ],
    footer: {
      text: 'This is a system-generated document by SmartBranch.',
      italics: true,
      fontSize: 8,
      alignment: 'center',
      margin: [0, 10, 0, 0],
    },
  }

  return new Promise<Buffer>((resolve, reject) => {
    try {
      const pdfDoc = printer.createPdfKitDocument(docDef)
      const chunks: Buffer[] = []
      pdfDoc.on('data', (c: Buffer) => chunks.push(c))
      pdfDoc.on('end', () => resolve(Buffer.concat(chunks)))
      pdfDoc.on('error', reject)
      pdfDoc.end()
    } catch (err) {
      reject(err)
    }
  })
}
