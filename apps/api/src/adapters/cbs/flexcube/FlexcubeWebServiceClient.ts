import axios, { AxiosInstance } from 'axios'
import { config } from '../../../config'
import { Errors } from '../../../shared/errors'
import { logger } from '../../../shared/logger'

export class FlexcubeWebServiceClient {
  private http: AxiosInstance

  constructor() {
    const { baseUrl, username, password } = config.cbs.flexcube.ws
    this.http = axios.create({
      baseURL: baseUrl,
      timeout: 10000,
      auth: { username, password },
      headers: { 'Content-Type': 'application/json' },
    })
  }

  async ping(): Promise<boolean> {
    try {
      await this.http.get('/ping')
      return true
    } catch {
      return false
    }
  }

  // Writes go through web service — getBalance via WS as fallback
  async getBalance(accountId: string): Promise<{ balance: number; availableBalance: number; currency: string }> {
    try {
      const res = await this.retryRequest(() =>
        this.http.get(`/accounts/${accountId}/balance`)
      )
      return {
        balance: res.data.currentBalance,
        availableBalance: res.data.availableBalance,
        currency: res.data.currencyCode,
      }
    } catch (err) {
      logger.error('FLEXCUBE WS getBalance failed', { accountId, error: String(err) })
      throw Errors.cbsUnavailable()
    }
  }

  private async retryRequest<T>(fn: () => Promise<T>, attempts = 3): Promise<T> {
    for (let i = 0; i < attempts; i++) {
      try { return await fn() } catch (err) {
        if (i === attempts - 1) throw err
        await new Promise(r => setTimeout(r, 500 * Math.pow(2, i)))
      }
    }
    throw Errors.cbsUnavailable()
  }
}
