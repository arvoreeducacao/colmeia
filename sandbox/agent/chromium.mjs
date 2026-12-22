import { spawn } from 'node:child_process'
import { mkdirSync, openSync } from 'node:fs'

export const AGENT_CDP_PORT = 9222
export const CANDIDATE_CDP_PORT = 9223
const STATE = '/tmp/sandbox-browser'

async function ready(port) {
  return fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(1_000) })
    .then((res) => res.ok)
    .catch(() => false)
}

export async function ensureChromium(port) {
  const url = `http://127.0.0.1:${port}`
  if (await ready(port)) return url
  const home = `${STATE}/${port}`
  mkdirSync(`${home}/profile`, { recursive: true })
  const log = openSync(`${home}/chromium.log`, 'a')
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
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${home}/profile`,
      '--window-size=1280,800',
      'about:blank',
    ],
    { detached: true, stdio: ['ignore', log, log] },
  ).unref()
  for (let i = 0; i < 100; i++) {
    if (await ready(port)) return url
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  throw new Error('the sandbox browser did not start')
}
