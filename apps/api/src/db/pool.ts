import { Pool } from 'pg'
import { config } from '../config'

export const db = new Pool({
  host: config.postgres.host,
  port: config.postgres.port,
  database: config.postgres.database,
  user: config.postgres.user,
  password: config.postgres.password,
  max: 10,
  idleTimeoutMillis: 30000,
})

db.on('error', (err) => {
  console.error('Unexpected DB pool error', err)
})
