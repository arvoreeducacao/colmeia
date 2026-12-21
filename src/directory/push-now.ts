import { loadConfig } from '../config.js'
import { CoreStore } from '../core/store.js'
import { createPool } from '../db/pool.js'
import { directoryPushConfigOf, pushDirectory } from './push.js'

const pushConfig = directoryPushConfigOf(process.env)
if (!pushConfig) {
  console.error('directory push is off: set POLEN_COLMEIA_URL and POLEN_DIRECTORY_KEY')
  process.exit(1)
}
const pool = createPool(loadConfig().databaseUrl)
try {
  const sent = await pushDirectory(pushConfig, new CoreStore(pool))
  console.log(`directory push: sent ${sent} people`)
} catch (error) {
  console.error(`directory push failed: ${error instanceof Error ? error.message : 'unknown error'}`)
  process.exitCode = 1
} finally {
  await pool.end()
}
