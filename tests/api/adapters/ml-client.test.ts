jest.mock('axios')
import axios from 'axios'
import { HttpMLClient } from '../../../apps/api/src/adapters/ml/HttpMLClient'
import { FakeMLClient } from '../../../apps/api/src/adapters/ml/MLClient'

const mockedAxios = axios as jest.Mocked<typeof axios>

describe('HttpMLClient', () => {
  it('posts base64 image to /ocr and maps the response', async () => {
    mockedAxios.post = jest.fn().mockResolvedValue({
      data: { fields: { name: 'A', dob: 'B', idNumber: 'C', address: 'D' }, rawText: 'x', confidence: 91 },
    })
    const client = new HttpMLClient()
    const res = await client.ocr(Buffer.from('hello'))
    expect(res.confidence).toBe(91)
    const [url, body] = (mockedAxios.post as jest.Mock).mock.calls[0]
    expect(url).toContain('/ocr')
    expect(body.image).toBe(Buffer.from('hello').toString('base64'))
  })

  it('faceMatch sends both images base64', async () => {
    mockedAxios.post = jest.fn().mockResolvedValue({ data: { match: true, confidence: 88 } })
    const client = new HttpMLClient()
    const res = await client.faceMatch(Buffer.from('s'), Buffer.from('i'))
    expect(res.match).toBe(true)
    const [, body] = (mockedAxios.post as jest.Mock).mock.calls[0]
    expect(body.selfie).toBe(Buffer.from('s').toString('base64'))
    expect(body.idPhoto).toBe(Buffer.from('i').toString('base64'))
  })
})

describe('FakeMLClient', () => {
  it('returns configured low confidence + failed checks', async () => {
    const fake = new FakeMLClient({ confidence: 40, match: false, live: false, duplicate: true })
    expect((await fake.liveness(Buffer.from(''))).live).toBe(false)
    expect((await fake.faceMatch(Buffer.from(''), Buffer.from(''))).confidence).toBe(40)
    expect((await fake.fraudCheck([])).duplicate).toBe(true)
  })
})
