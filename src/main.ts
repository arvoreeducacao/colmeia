import { serve } from '@hono/node-server'
import { createModelGateway, createUnconfiguredGateway, loadGatewayConfig } from './agents/gateway.js'
import { SessionStore } from './auth/sessions.js'
import { loadConfig } from './config.js'
import { CoreStore } from './core/store.js'
import { migrate } from './db/migrate.js'
import { createPool } from './db/pool.js'
import { createGmail, loadGmailConfig } from './recruiting/channels/gmail.js'
import { createGoogleCalendar, loadGoogleCalendarConfig } from './recruiting/channels/google.js'
import { createWhatsAppMessenger, loadWhatsAppConfig } from './recruiting/channels/whatsapp.js'
import { createRecruitingModule } from './recruiting/index.js'
import { createChannelMessenger, createUnavailableCalendar } from './recruiting/ports.js'
import { createApp } from './server/app.js'

const config = loadConfig()
if (!config.databaseUrl) throw new Error('DATABASE_URL is required')
const pool = createPool(config.databaseUrl)
await migrate(pool)
const core = new CoreStore(pool)
const gatewayConfig = loadGatewayConfig()
const whatsapp = loadWhatsAppConfig()
const gmail = loadGmailConfig()
const calendarConfig = loadGoogleCalendarConfig()
const mailbox = gmail ? createGmail(gmail) : undefined
const recruiting = createRecruitingModule({
  pool,
  core,
  gateway: gatewayConfig ? createModelGateway(gatewayConfig) : createUnconfiguredGateway(),
  messenger: createChannelMessenger({
    whatsapp: whatsapp ? createWhatsAppMessenger(whatsapp) : undefined,
    email: mailbox?.messenger,
  }),
  calendar: calendarConfig
    ? createGoogleCalendar(calendarConfig, async (id) => (await core.getPerson(id))?.workEmail)
    : createUnavailableCalendar(),
  whatsapp,
  inbox: mailbox,
})
if (gatewayConfig) {
  recruiting.startScreening()
  if (mailbox) recruiting.startInbox()
} else console.warn('AI_GATEWAY_API_KEY is not set: recruiting agents are off')
for (const [name, configured] of Object.entries({ whatsapp, email: gmail, calendar: calendarConfig })) {
  if (!configured) console.warn(`recruiting ${name} channel is not configured`)
}
const app = createApp({ config, core, sessions: new SessionStore(pool), recruiting })
serve({ fetch: app.fetch, port: config.port }, (info) => {
  console.log(`enxame listening on ${info.port}`)
})
