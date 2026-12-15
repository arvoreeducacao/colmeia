import { serve } from '@hono/node-server'
import { createModelGateway, createUnconfiguredGateway, loadGatewayConfig } from './agents/gateway.js'
import { SessionStore } from './auth/sessions.js'
import { loadConfig } from './config.js'
import { CoreStore } from './core/store.js'
import { migrate } from './db/migrate.js'
import { createPool } from './db/pool.js'
import { createRecruitingModule } from './recruiting/index.js'
import { createFakeCalendar, createFakeMessenger } from './recruiting/ports.js'
import { createApp } from './server/app.js'

const config = loadConfig()
if (!config.databaseUrl) throw new Error('DATABASE_URL is required')
const pool = createPool(config.databaseUrl)
await migrate(pool)
const core = new CoreStore(pool)
const gatewayConfig = loadGatewayConfig()
const recruiting = createRecruitingModule({
  pool,
  core,
  gateway: gatewayConfig ? createModelGateway(gatewayConfig) : createUnconfiguredGateway(),
  messenger: createFakeMessenger(),
  calendar: createFakeCalendar(),
})
if (gatewayConfig) recruiting.startScreening()
else console.warn('AI_GATEWAY_API_KEY is not set: recruiting agents are off')
const app = createApp({ config, core, sessions: new SessionStore(pool), recruiting })
serve({ fetch: app.fetch, port: config.port }, (info) => {
  console.log(`enxame listening on ${info.port}`)
})
