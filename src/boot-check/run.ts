import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { createServer } from 'node:net'
import pg from 'pg'
import { fictionalSettings } from './settings.js'

const START_LIMIT_MS = 60_000
const SETTLE_MS = 5_000
const LOOPS_STARTED = 'this copy runs the background loops'
const SWITCHED_OFF = /\b(is|are) (not set|not configured|off)\b/

async function freePort(): Promise<number> {
  const probe = createServer()
  await new Promise<void>((resolve) => probe.listen(0, resolve))
  const address = probe.address()
  await new Promise((resolve) => probe.close(resolve))
  if (!address || typeof address === 'string') throw new Error('no free port')
  return address.port
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

const testDatabaseUrl = process.env.TEST_DATABASE_URL
if (!testDatabaseUrl) throw new Error('TEST_DATABASE_URL is required')
const admin = new pg.Client({ connectionString: testDatabaseUrl })
await admin.connect()
const database = `boot_check_${randomUUID().replaceAll('-', '')}`
await admin.query(`CREATE DATABASE ${database}`)
const databaseUrl = new URL(testDatabaseUrl)
databaseUrl.pathname = `/${database}`

const port = await freePort()
const startedAt = Date.now()
const server = spawn(
  process.execPath,
  ['--import', 'tsx', '--import', './src/boot-check/offline.ts', 'src/main.ts'],
  {
    env: {
      PATH: process.env.PATH,
      HOME: process.env.HOME,
      USER: process.env.USER,
      ...fictionalSettings(databaseUrl.href, port),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  },
)
let output = ''
for (const stream of [server.stdout, server.stderr])
  stream.setEncoding('utf8').on('data', (chunk: string) => {
    output += chunk
  })
let exited = false
const exit = new Promise<void>((resolve) =>
  server.once('close', () => {
    exited = true
    resolve()
  }),
)

const healthy = () =>
  fetch(`http://127.0.0.1:${port}/healthz`).then(
    (response) => response.ok,
    () => false,
  )

async function problem(): Promise<string | null> {
  while (!(output.includes(LOOPS_STARTED) && (await healthy()))) {
    if (exited) return 'the server stopped before it answered the health check'
    if (Date.now() - startedAt > START_LIMIT_MS) return 'the server did not get healthy in time'
    await wait(200)
  }
  const seconds = ((Date.now() - startedAt) / 1000).toFixed(1)
  await Promise.race([wait(SETTLE_MS), exit])
  if (exited || !(await healthy())) return 'the server stopped right after it started'
  const off = output.split('\n').filter((line) => SWITCHED_OFF.test(line))
  if (off.length > 0)
    return `part of the server did not start: add its setting to src/boot-check/settings.ts\n${off.join('\n')}`
  console.log(`the server started and answered the health check in ${seconds} s`)
  return null
}

const found = await problem()
if (!exited) server.kill()
await exit
await admin.query(`DROP DATABASE ${database} WITH (FORCE)`)
await admin.end()
if (found) {
  console.error(`${output}\nboot check failed: ${found}`)
  process.exitCode = 1
}
