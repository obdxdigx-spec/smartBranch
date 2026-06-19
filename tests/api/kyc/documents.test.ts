const rows: any[] = []
jest.mock('../../../apps/api/src/db/pool', () => ({
  db: {
    query: jest.fn(async (sql: string, params: any[]) => {
      if (/INSERT INTO kyc_documents/i.test(sql)) {
        const row = { id: 'doc-1', application_id: params[0], doc_type: params[1], ciphertext: params[2], iv: params[3], auth_tag: params[4], mime_type: params[5] }
        rows.push(row)
        return { rows: [{ id: 'doc-1' }] }
      }
      if (/SELECT .* FROM kyc_documents WHERE id/i.test(sql)) {
        const r = rows.find(x => x.id === params[0])
        return { rows: r ? [r] : [] }
      }
      return { rows: [] }
    }),
  },
}))

import { documentsService } from '../../../apps/api/src/modules/kyc/documents.service'

describe('documentsService', () => {
  it('stores encrypted bytes and decrypts them back on fetch', async () => {
    const original = Buffer.from('PNGDATA-secret-image')
    const { id } = await documentsService.store('app-1', 'passport', 'image/png', original)
    expect(id).toBe('doc-1')
    const fetched = await documentsService.fetch(id)
    expect(fetched).not.toBeNull()
    expect(fetched!.bytes.equals(original)).toBe(true)
    expect(fetched!.mimeType).toBe('image/png')
    // stored ciphertext must NOT equal the plaintext
    const stored = rows[0].ciphertext as Buffer
    expect(stored.equals(original)).toBe(false)
  })

  it('returns null for an unknown document id', async () => {
    expect(await documentsService.fetch('nope')).toBeNull()
  })
})
