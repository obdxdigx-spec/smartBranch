import { createClient } from 'redis'
import { config } from '../../config'
import { logger } from '../../shared/logger'
import { ConversationSession } from './types'

const TTL = 1800   // 30 minutes, refreshed on every save
const redis = createClient({ url: config.redis.url })
redis.connect().catch(err => logger.error('Redis connect error (session)', { error: String(err) }))

function key(mobile: string) { return `conv:${mobile}` }

export const sessionService = {
  async get(mobile: string): Promise<ConversationSession | null> {
    const raw = await redis.get(key(mobile))
    return raw ? (JSON.parse(raw) as ConversationSession) : null
  },
  async save(session: ConversationSession): Promise<void> {
    await redis.set(key(session.mobile), JSON.stringify(session), { EX: TTL })
  },
  async clear(mobile: string): Promise<void> {
    await redis.del(key(mobile))
  },
}
