export function maskAccount(accountId: string): string {
  if (accountId.length <= 4) return '****'
  return `****${accountId.slice(-4)}`
}

function maskPII(meta: Record<string, unknown>): Record<string, unknown> {
  const masked = { ...meta }
  if (masked.accountId) masked.accountId = maskAccount(masked.accountId as string)
  if (masked.mobile) masked.mobile = `****${String(masked.mobile).slice(-4)}`
  return masked
}

export const logger = {
  info(message: string, meta?: Record<string, unknown>) {
    console.log(JSON.stringify({ level: 'info', message, ...(meta ? maskPII(meta) : {}) }))
  },
  warn(message: string, meta?: Record<string, unknown>) {
    console.warn(JSON.stringify({ level: 'warn', message, ...(meta ? maskPII(meta) : {}) }))
  },
  error(message: string, meta?: Record<string, unknown>) {
    console.error(JSON.stringify({ level: 'error', message, ...(meta ? maskPII(meta) : {}) }))
  },
}
