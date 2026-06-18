import { createApp } from './app'
import { config } from './config'
import { initAdapter } from './adapters/cbs/adapter.factory'

async function start() {
  await initAdapter()
  const app = createApp()
  app.listen(config.port, () => {
    console.log(`SmartBranch API running on port ${config.port}`)
  })
}

start().catch(err => {
  console.error('Failed to start server:', err)
  process.exit(1)
})
