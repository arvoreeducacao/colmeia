import { serve } from '@hono/node-server'
import { loadConfig } from './config.js'
import { createApp } from './server/app.js'

const config = loadConfig()
serve({ fetch: createApp().fetch, port: config.port }, (info) => {
  console.log(`enxame listening on ${info.port}`)
})
