import type { Config } from 'jest'
import path from 'path'

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-min-32-chars-for-jest-tests'
process.env.CBS_ADAPTER = process.env.CBS_ADAPTER || 'mock'
process.env.NODE_ENV = process.env.NODE_ENV || 'test'
process.env.ENCRYPTION_KEY = process.env.ENCRYPTION_KEY || '0000000000000000000000000000000000000000000000000000000000000000'
process.env.POSTGRES_DB = process.env.POSTGRES_DB || 'smartbranch'
process.env.POSTGRES_USER = process.env.POSTGRES_USER || 'smartbranch'
process.env.POSTGRES_PASSWORD = process.env.POSTGRES_PASSWORD || 'changeme'
process.env.REDIS_URL = process.env.REDIS_URL || 'redis://:changeme@redis:6379'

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
        },
      },
    ],
  },
}

export default config
