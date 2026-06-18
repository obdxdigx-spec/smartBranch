import type { Config } from 'jest'
import path from 'path'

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
