export const config = {
  nodeEnv: process.env.NODE_ENV ?? 'development',
  port: parseInt(process.env.PORT ?? '3000', 10),
  jwtSecret: requireJwtSecret(),
  encryptionKey: requireEncryptionKey(),
  postgres: {
    host: process.env.POSTGRES_HOST ?? 'postgres',
    port: parseInt(process.env.POSTGRES_PORT ?? '5432', 10),
    database: requireEnv('POSTGRES_DB'),
    user: requireEnv('POSTGRES_USER'),
    password: requireEnv('POSTGRES_PASSWORD'),
  },
  redis: {
    url: requireEnv('REDIS_URL'),
  },
  cbs: {
    adapter: (process.env.CBS_ADAPTER ?? 'mock') as 'mock' | 'flexcube',
    flexcube: {
      readMode: (process.env.FLEXCUBE_READ_MODE ?? 'db') as 'db' | 'webservice',
      writeMode: 'webservice' as const,
      ws: {
        baseUrl: process.env.FLEXCUBE_WS_BASE_URL ?? '',
        username: process.env.FLEXCUBE_WS_USERNAME ?? '',
        password: process.env.FLEXCUBE_WS_PASSWORD ?? '',
      },
      db: {
        host: process.env.FLEXCUBE_DB_HOST ?? '',
        port: parseInt(process.env.FLEXCUBE_DB_PORT ?? '1521', 10),
        service: process.env.FLEXCUBE_DB_SERVICE ?? 'FCUBS',
        username: process.env.FLEXCUBE_DB_USERNAME ?? '',
        password: process.env.FLEXCUBE_DB_PASSWORD ?? '',
        poolSize: parseInt(process.env.FLEXCUBE_DB_POOL_SIZE ?? '10', 10),
      },
    },
  },
  sms: {
    gatewayUrl: process.env.SMS_GATEWAY_URL ?? '',
    apiKey: process.env.SMS_GATEWAY_API_KEY ?? '',
  },
  bankName: requireEnv('BANK_NAME'),
  whatsapp: {
    phoneNumberId: requireEnv('WHATSAPP_PHONE_NUMBER_ID'),
    accessToken: requireEnv('WHATSAPP_ACCESS_TOKEN'),
    verifyToken: requireEnv('WHATSAPP_VERIFY_TOKEN'),
    webhookSecret: requireEnv('WHATSAPP_WEBHOOK_SECRET'),
  },
  ml: {
    engine: process.env.ML_ENGINE ?? 'stub',
    serviceUrl: process.env.ML_SERVICE_URL ?? 'http://ml-service:8000',
  },
  kyc: {
    thresholds: {
      ocrMin: parseInt(process.env.KYC_OCR_MIN ?? '80', 10),
      faceMatchMin: parseInt(process.env.KYC_FACE_MATCH_MIN ?? '80', 10),
      livenessMin: parseInt(process.env.KYC_LIVENESS_MIN ?? '80', 10),
    },
    productTiers: { savings: 2, current: 1 } as Record<string, 1 | 2>,
  },
}

function requireEnv(key: string): string {
  const val = process.env[key]
  if (!val) throw new Error(`Missing required environment variable: ${key}`)
  return val
}

function requireJwtSecret(): string {
  const val = requireEnv('JWT_SECRET')
  if (val.length < 32) throw new Error('JWT_SECRET must be at least 32 characters')
  return val
}

function requireEncryptionKey(): string {
  const val = requireEnv('ENCRYPTION_KEY')
  if (!/^[0-9a-fA-F]{64}$/.test(val))
    throw new Error('ENCRYPTION_KEY must be 64 hex characters (32 bytes)')
  if (val === '0'.repeat(64))
    throw new Error('ENCRYPTION_KEY must not be the all-zero default — generate a secure random key')
  return val
}
