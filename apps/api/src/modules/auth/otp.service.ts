import { createClient } from 'redis'
import { config } from '../../config'
import { Errors } from '../../shared/errors'
import { logger } from '../../shared/logger'

const OTP_TTL = 300        // 5 minutes
const MAX_ATTEMPTS = 3
const LOCKOUT_TTL = 900    // 15 minutes

const redis = createClient({ url: config.redis.url })
redis.connect().catch(err => logger.error('Redis connect error', { error: String(err) }))

function otpKey(mobile: string) { return `otp:${mobile}` }
function attemptsKey(mobile: string) { return `otp_attempts:${mobile}` }
function lockKey(mobile: string) { return `otp_lock:${mobile}` }

export const otpService = {
  async generate(mobile: string): Promise<string> {
    const locked = await redis.get(lockKey(mobile))
    if (locked) {
      const ttl = await redis.ttl(lockKey(mobile))
      throw Errors.otpLocked(Math.ceil(ttl / 60))
    }
    const { randomInt } = await import('crypto')
    const otp = String(randomInt(100000, 1000000))
    await redis.set(otpKey(mobile), otp, { EX: OTP_TTL })
    await redis.del(attemptsKey(mobile))
    return otp
  },

  async verify(mobile: string, otp: string): Promise<boolean> {
    const locked = await redis.get(lockKey(mobile))
    if (locked) {
      const ttl = await redis.ttl(lockKey(mobile))
      throw Errors.otpLocked(Math.ceil(ttl / 60))
    }

    const stored = await redis.get(otpKey(mobile))
    if (!stored) {
      throw Errors.invalidOtp()  // expired — don't burn attempts
    }
    if (stored !== otp) {
      const attempts = await redis.incr(attemptsKey(mobile))
      if (attempts === 1) await redis.expire(attemptsKey(mobile), OTP_TTL)
      if (attempts >= MAX_ATTEMPTS) {
        await redis.set(lockKey(mobile), '1', { EX: LOCKOUT_TTL })
        await redis.del(otpKey(mobile))
        throw Errors.otpLocked(LOCKOUT_TTL / 60)
      }
      throw Errors.invalidOtp()
    }

    await redis.del(otpKey(mobile))
    await redis.del(attemptsKey(mobile))
    return true
  },
}
