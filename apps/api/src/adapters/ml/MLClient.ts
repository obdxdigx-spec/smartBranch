export interface OcrFields {
  name: string
  dob: string
  idNumber: string
  address: string
}

export interface MLClient {
  ocr(image: Buffer): Promise<{ fields: OcrFields; rawText: string; confidence: number }>
  classify(image: Buffer): Promise<{ docType: string; confidence: number }>
  faceMatch(selfie: Buffer, idPhoto: Buffer): Promise<{ match: boolean; confidence: number }>
  liveness(selfie: Buffer): Promise<{ live: boolean; confidence: number }>
  fraudCheck(docs: Buffer[]): Promise<{ duplicate: boolean; matches: string[]; confidence: number }>
}

// In-process fake for tests. Configure the returned confidence/booleans per scenario.
export class FakeMLClient implements MLClient {
  constructor(
    private opts: {
      confidence?: number
      match?: boolean
      live?: boolean
      duplicate?: boolean
      fields?: OcrFields
    } = {},
  ) {}

  private c() { return this.opts.confidence ?? 95 }

  async ocr(_image: Buffer) {
    return {
      fields: this.opts.fields ?? { name: 'JOHN DOE', dob: '1990-01-01', idNumber: 'ID0001234567', address: '1 Demo Street' },
      rawText: 'JOHN DOE',
      confidence: this.c(),
    }
  }
  async classify(_image: Buffer) { return { docType: 'passport', confidence: this.c() } }
  async faceMatch(_selfie: Buffer, _idPhoto: Buffer) { return { match: this.opts.match ?? true, confidence: this.c() } }
  async liveness(_selfie: Buffer) { return { live: this.opts.live ?? true, confidence: this.c() } }
  async fraudCheck(_docs: Buffer[]) { return { duplicate: this.opts.duplicate ?? false, matches: [], confidence: this.c() } }
}
