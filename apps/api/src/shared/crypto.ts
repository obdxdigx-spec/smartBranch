import { createCipheriv, createDecipheriv, randomBytes } from 'crypto'
import { config } from '../config'

const ALGORITHM = 'aes-256-gcm'

export function encrypt(plaintext: string): string {
  const key = Buffer.from(config.encryptionKey, 'hex')
  const iv = randomBytes(12)
  const cipher = createCipheriv(ALGORITHM, key, iv)
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`
}

export function decrypt(ciphertext: string): string {
  const key = Buffer.from(config.encryptionKey, 'hex')
  const [ivHex, tagHex, dataHex] = ciphertext.split(':')
  const decipher = createDecipheriv(ALGORITHM, key, Buffer.from(ivHex, 'hex'))
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'))
  return decipher.update(Buffer.from(dataHex, 'hex')).toString('utf8') + decipher.final('utf8')
}

export function encryptBuffer(plain: Buffer): { ciphertext: Buffer; iv: Buffer; authTag: Buffer } {
  const key = Buffer.from(config.encryptionKey, 'hex')
  const iv = randomBytes(12)
  const cipher = createCipheriv(ALGORITHM, key, iv)
  const ciphertext = Buffer.concat([cipher.update(plain), cipher.final()])
  return { ciphertext, iv, authTag: cipher.getAuthTag() }
}

export function decryptBuffer(ciphertext: Buffer, iv: Buffer, authTag: Buffer): Buffer {
  const key = Buffer.from(config.encryptionKey, 'hex')
  const decipher = createDecipheriv(ALGORITHM, key, iv)
  decipher.setAuthTag(authTag)
  return Buffer.concat([decipher.update(ciphertext), decipher.final()])
}
