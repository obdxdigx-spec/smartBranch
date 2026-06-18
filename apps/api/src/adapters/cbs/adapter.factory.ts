import { config } from '../../config'
import { CBSAdapter } from './CBSAdapter'
import { MockAdapter } from './mock/MockAdapter'
import { FlexcubeAdapter } from './flexcube/FlexcubeAdapter'

let instance: CBSAdapter | null = null

export async function initAdapter(): Promise<void> {
  if (config.cbs.adapter === 'flexcube') {
    const adapter = new FlexcubeAdapter()
    await adapter.init()
    instance = adapter
  } else {
    instance = new MockAdapter()
  }
}

export function createAdapter(): CBSAdapter {
  // Lazily initialise MockAdapter synchronously so existing callers that invoke
  // createAdapter() at module load time (before initAdapter() is awaited) continue
  // to work in mock/test mode. For flexcube mode, initAdapter() must be called
  // first via the async server bootstrap in index.ts.
  if (!instance) {
    if (config.cbs.adapter !== 'flexcube') {
      instance = new MockAdapter()
    } else {
      throw new Error('CBS adapter not initialised — call initAdapter() first')
    }
  }
  return instance
}
