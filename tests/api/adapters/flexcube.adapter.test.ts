import { FlexcubeAdapter } from '../../../apps/api/src/adapters/cbs/flexcube/FlexcubeAdapter'

// We test with mocked dependencies — no live CBS needed
jest.mock('../../../apps/api/src/adapters/cbs/flexcube/FlexcubeWebServiceClient')
jest.mock('../../../apps/api/src/adapters/cbs/flexcube/FlexcubeDBReader')

import { FlexcubeWebServiceClient } from '../../../apps/api/src/adapters/cbs/flexcube/FlexcubeWebServiceClient'
import { FlexcubeDBReader } from '../../../apps/api/src/adapters/cbs/flexcube/FlexcubeDBReader'

const mockWS = FlexcubeWebServiceClient as jest.MockedClass<typeof FlexcubeWebServiceClient>
const mockDB = FlexcubeDBReader as jest.MockedClass<typeof FlexcubeDBReader>

describe('FlexcubeAdapter (hybrid mode)', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    mockDB.prototype.getBalance = jest.fn().mockResolvedValue({ balance: 50000, availableBalance: 48000, currency: 'INR' })
    mockDB.prototype.getStatement = jest.fn().mockResolvedValue([])
    mockDB.prototype.getAccounts = jest.fn().mockResolvedValue([])
    mockWS.prototype.ping = jest.fn().mockResolvedValue(true)
  })

  it('uses DB reader for getBalance in hybrid mode', async () => {
    const adapter = new FlexcubeAdapter({ readMode: 'db', writeMode: 'webservice' } as any)
    const result = await adapter.getBalance('ACC001')
    expect(mockDB.prototype.getBalance).toHaveBeenCalledWith('ACC001')
    expect(result.balance).toBe(50000)
  })

  it('ping delegates to web service client', async () => {
    const adapter = new FlexcubeAdapter({ readMode: 'db', writeMode: 'webservice' } as any)
    const ok = await adapter.ping()
    expect(mockWS.prototype.ping).toHaveBeenCalled()
    expect(ok).toBe(true)
  })
})
