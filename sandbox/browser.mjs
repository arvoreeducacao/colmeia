import { spawn } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { AGENT_CDP_PORT, ensureChromium } from './agent/chromium.mjs'

const OUTPUT = '/tmp/sandbox-browser/output'

mkdirSync(OUTPUT, { recursive: true })
const cdpUrl = await ensureChromium(AGENT_CDP_PORT)
const mcp = spawn(
  'playwright-mcp',
  ['--cdp-endpoint', cdpUrl, '--output-dir', OUTPUT, '--viewport-size', '1280x800'],
  { stdio: 'inherit' },
)
mcp.on('exit', (code) => process.exit(code ?? 0))
