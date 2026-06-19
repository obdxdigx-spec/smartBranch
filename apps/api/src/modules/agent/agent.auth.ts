import { scryptSync, randomBytes, timingSafeEqual } from 'crypto'
import jwt from 'jsonwebtoken'
import { db } from '../../db/pool'
import { config } from '../../config'

export function hashPassword(password: string): string {
  const salt = randomBytes(16)
  const dk = scryptSync(password, salt, 64)
  return `${salt.toString('hex')}:${dk.toString('hex')}`
}

export function verifyPassword(password: string, stored: string): boolean {
  const [saltHex, hashHex] = stored.split(':')
  if (!saltHex || !hashHex) return false
  const dk = scryptSync(password, Buffer.from(saltHex, 'hex'), 64)
  const expected = Buffer.from(hashHex, 'hex')
  return dk.length === expected.length && timingSafeEqual(dk, expected)
}

export const agentAuth = {
  async ensureSeedAgent(): Promise<void> {
    const username = process.env.AGENT_SEED_USERNAME ?? 'demo-agent'
    const password = process.env.AGENT_SEED_PASSWORD ?? 'demo-agent-pass'
    const existing = await db.query(`SELECT id FROM agents WHERE username = $1`, [username])
    if (existing.rows.length) return
    await db.query(`INSERT INTO agents (username, password_hash, role) VALUES ($1, $2, 'agent')`, [username, hashPassword(password)])
  },

  async login(username: string, password: string): Promise<{ token: string } | null> {
    const r = await db.query(`SELECT id, password_hash, role FROM agents WHERE username = $1`, [username])
    const row = r.rows[0]
    if (!row || !verifyPassword(password, row.password_hash)) return null
    const token = jwt.sign({ agentId: row.id, role: row.role }, config.jwtSecret, { expiresIn: '8h' })
    return { token }
  },
}
