import dns, { type LookupAddress } from 'node:dns'
import { syncBuiltinESMExports } from 'node:module'

const LOCAL = new Set(['localhost', '127.0.0.1', '::1'])
const lookup = dns.lookup as (...args: unknown[]) => void

function offlineLookup(host: string, ...rest: unknown[]) {
  if (LOCAL.has(host)) return lookup(host, ...rest)
  const done = rest.at(-1) as (error: Error, address: string | LookupAddress[], family: number) => void
  const error = Object.assign(new Error(`the boot check has no network: ${host}`), { code: 'ENOTFOUND' })
  process.nextTick(() => done(error, '', 0))
}

dns.lookup = offlineLookup as unknown as typeof dns.lookup
syncBuiltinESMExports()
