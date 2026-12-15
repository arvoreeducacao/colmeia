import { serve } from '@hono/node-server'
import { SessionStore } from './auth/sessions.js'
import { loadConfig } from './config.js'
import { CoreStore } from './core/store.js'
import { migrate } from './db/migrate.js'
import { createPool } from './db/pool.js'
import { createApp } from './server/app.js'

const config = loadConfig()
if (!config.databaseUrl) throw new Error('DATABASE_URL is required')
const pool = createPool(config.databaseUrl)
await migrate(pool)
const app = createApp({ config, core: new CoreStore(pool), sessions: new SessionStore(pool) })
serve({ fetch: app.fetch, port: config.port }, (info) => {
  console.log(`enxame listening on ${info.port}`)
})
