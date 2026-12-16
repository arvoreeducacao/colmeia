import { spawn } from 'node:child_process'
import { mkdirSync, openSync } from 'node:fs'
import http from 'node:http'

const CDP_PORT = 9222
const STATE = '/tmp/sandbox-browser'

function cdpReady() {
  return new Promise((resolve) => {
    const req = http.get(
      { host: '127.0.0.1', port: CDP_PORT, path: '/json/version', timeout: 1000 },
      (res) => {
        res.resume()
        resolve(res.statusCode === 200)
      },
    )
    req.on('error', () => resolve(false))
    req.on('timeout', () => {
      req.destroy()
      resolve(false)
    })
  })
}

async function ensureBrowser() {
  if (await cdpReady()) return
  mkdirSync(`${STATE}/profile`, { recursive: true })
  const log = openSync(`${STATE}/chromium.log`, 'a')
  spawn(
    '/usr/bin/chromium',
    [
      '--headless=new',
      '--no-sandbox',
      '--disable-gpu',
      '--disable-dev-shm-usage',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-background-networking',
      '--disable-component-update',
      '--disable-sync',
      '--remote-debugging-address=127.0.0.1',
      `--remote-debugging-port=${CDP_PORT}`,
      `--user-data-dir=${STATE}/profile`,
      '--window-size=1280,800',
      'about:blank',
    ],
    { detached: true, stdio: ['ignore', log, log] },
  ).unref()
  for (let i = 0; i < 100; i++) {
    if (await cdpReady()) return
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  throw new Error('the sandbox browser did not start')
}

mkdirSync(STATE, { recursive: true })
await ensureBrowser()
const mcp = spawn(
  'playwright-mcp',
  [
    '--cdp-endpoint',
    `http://127.0.0.1:${CDP_PORT}`,
    '--output-dir',
    `${STATE}/output`,
    '--viewport-size',
    '1280x800',
  ],
  { stdio: 'inherit' },
)
mcp.on('exit', (code) => process.exit(code ?? 0))
