import type { Config } from 'jest'
import path from 'path'

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-min-32-chars-for-jest-tests'
process.env.CBS_ADAPTER = process.env.CBS_ADAPTER || 'mock'
process.env.NODE_ENV = process.env.NODE_ENV || 'test'
process.env.ENCRYPTION_KEY = process.env.ENCRYPTION_KEY || 'a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2'
process.env.POSTGRES_DB = process.env.POSTGRES_DB || 'smartbranch'
process.env.POSTGRES_USER = process.env.POSTGRES_USER || 'smartbranch'
process.env.POSTGRES_PASSWORD = process.env.POSTGRES_PASSWORD || 'changeme'
process.env.REDIS_URL = process.env.REDIS_URL || 'redis://:changeme@redis:6379'
process.env.BANK_NAME = process.env.BANK_NAME || 'Test Bank'
process.env.WHATSAPP_PHONE_NUMBER_ID = process.env.WHATSAPP_PHONE_NUMBER_ID || 'test-phone-id'
process.env.WHATSAPP_ACCESS_TOKEN = process.env.WHATSAPP_ACCESS_TOKEN || 'test-access-token'
process.env.WHATSAPP_VERIFY_TOKEN = process.env.WHATSAPP_VERIFY_TOKEN || 'test-verify-token'
process.env.WHATSAPP_WEBHOOK_SECRET = process.env.WHATSAPP_WEBHOOK_SECRET || 'test-webhook-secret'
process.env.ML_SERVICE_URL = process.env.ML_SERVICE_URL || 'http://ml-service:8000'

const config: Config = {
  testEnvironment: 'node',
  roots: ['../../tests/api'],
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/src/$1',
  },
  modulePaths: [path.resolve(__dirname, 'node_modules')],
  transform: {
    '^.+\\.tsx?$': [
      'ts-jest',
      {
        tsconfig: {
          esModuleInterop: true,
          strict: true,
          target: 'ES2022',
          module: 'CommonJS',
          skipLibCheck: true,
          resolveJsonModule: true,
          typeRoots: [path.resolve(__dirname, 'node_modules/@types')],
          baseUrl: '.',
          // Test-only module-resolution aid: ensures bare imports (e.g. axios) resolve from apps/api/node_modules
          paths: {
            '*': [path.resolve(__dirname, 'node_modules/*')],
          },
        },
      },
    ],
  },
}

export default config
