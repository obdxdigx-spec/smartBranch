import { config } from '../../config'
import { CBSAdapter } from './CBSAdapter'
import { MockAdapter } from './mock/MockAdapter'

let instance: CBSAdapter | null = null

export function createAdapter(): CBSAdapter {
  if (instance) return instance
  if (config.cbs.adapter === 'mock') {
    instance = new MockAdapter()
    return instance
  }
  // FlexcubeAdapter registered in Task 8
  throw new Error(`Unknown CBS adapter: ${config.cbs.adapter}`)
}
