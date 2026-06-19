import axios, { AxiosInstance } from 'axios'
import { config } from '../../config'
import { MLClient, OcrFields } from './MLClient'

export class HttpMLClient implements MLClient {
  private http: AxiosInstance
  constructor() {
    this.http = axios.create({ baseURL: config.ml.serviceUrl, timeout: 15000 })
  }
  private b64(buf: Buffer) { return buf.toString('base64') }

  async ocr(image: Buffer) {
    const { data } = await this.http.post('/ocr', { image: this.b64(image) })
    return data as { fields: OcrFields; rawText: string; confidence: number }
  }
  async classify(image: Buffer) {
    const { data } = await this.http.post('/classify', { image: this.b64(image) })
    return data as { docType: string; confidence: number }
  }
  async faceMatch(selfie: Buffer, idPhoto: Buffer) {
    const { data } = await this.http.post('/face-match', { selfie: this.b64(selfie), idPhoto: this.b64(idPhoto) })
    return data as { match: boolean; confidence: number }
  }
  async liveness(selfie: Buffer) {
    const { data } = await this.http.post('/liveness', { selfie: this.b64(selfie) })
    return data as { live: boolean; confidence: number }
  }
  async fraudCheck(docs: Buffer[]) {
    const { data } = await this.http.post('/fraud-check', { docs: docs.map(d => this.b64(d)) })
    return data as { duplicate: boolean; matches: string[]; confidence: number }
  }
}

export const httpMLClient = new HttpMLClient()
