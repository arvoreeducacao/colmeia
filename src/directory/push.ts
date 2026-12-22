import { accessHeadersOf, httpsBase } from '../accounts/http.js'
import type { CoreEventBus } from '../core/events.js'
import { type DirectorySource, directoryEntries } from './entries.js'

export const PUSH_DELAY_MS = 120_000
export const PUSH_TIMEOUT_MS = 20_000
export const PUSH_INTERVAL_MS = 3_600_000

export const DEFAULT_GROUPING_TEAMS = 'Institucional'

export type DirectoryPushConfig = {
  baseUrl: string
  apiKey: string
  accessHeaders: Record<string, string>
  groupingTeams: string[]
}

export function directoryPushConfigOf(env: NodeJS.ProcessEnv): DirectoryPushConfig | null {
  const url = env.POLEN_COLMEIA_URL
  const apiKey = env.POLEN_DIRECTORY_KEY
  if (!url || !apiKey) return null
  return {
    baseUrl: httpsBase(url, 'POLEN_COLMEIA_URL'),
    apiKey,
    accessHeaders: accessHeadersOf(env),
    groupingTeams: (env.POLEN_GROUPING_TEAMS ?? DEFAULT_GROUPING_TEAMS)
      .split(',')
      .map((name) => name.trim())
      .filter(Boolean),
  }
}

export async function pushDirectory(
  config: DirectoryPushConfig,
  source: DirectorySource,
  fetcher: typeof fetch = fetch,
): Promise<number> {
  const [people, teams] = await Promise.all([source.listPeople(), source.listTeams()])
  const entries = directoryEntries(people, teams, config.groupingTeams)
  const response = await fetcher(`${config.baseUrl}/internal/colmeia/directory`, {
    method: 'PUT',
    headers: {
      ...config.accessHeaders,
      'x-api-key': config.apiKey,
      'content-type': 'application/json',
      accept: 'application/json',
    },
    body: JSON.stringify({ people: entries }),
    redirect: 'manual',
    signal: AbortSignal.timeout(PUSH_TIMEOUT_MS),
  })
  if (!response.ok) throw new Error(`directory push answered ${response.status}`)
  return entries.length
}

export type DirectoryPusherDeps = {
  config: DirectoryPushConfig
  source: DirectorySource
  fetcher?: typeof fetch
  delayMs?: number
  log?: Pick<Console, 'log' | 'error'>
}

export class DirectoryPusher {
  private timer: ReturnType<typeof setTimeout> | null = null
  private running: Promise<void> = Promise.resolve()

  constructor(private readonly deps: DirectoryPusherDeps) {}

  listen(events: CoreEventBus): void {
    const schedule = () => this.schedule()
    events.on('person.created', schedule)
    events.on('person.updated', schedule)
    events.on('person.offboarded', schedule)
    events.on('team.updated', schedule)
  }

  start(intervalMs = PUSH_INTERVAL_MS): void {
    const resend = () => {
      this.running = this.running.then(() => this.send())
    }
    resend()
    setInterval(resend, intervalMs).unref?.()
  }

  schedule(): void {
    if (this.timer) clearTimeout(this.timer)
    this.timer = setTimeout(() => {
      this.timer = null
      this.running = this.running.then(() => this.send())
    }, this.deps.delayMs ?? PUSH_DELAY_MS)
    this.timer.unref?.()
  }

  idle(): Promise<void> {
    return this.running
  }

  private async send(): Promise<void> {
    const log = this.deps.log ?? console
    try {
      const sent = await pushDirectory(this.deps.config, this.deps.source, this.deps.fetcher)
      log.log(`directory push: sent ${sent} people`)
    } catch (error) {
      log.error(`directory push failed: ${error instanceof Error ? error.message : 'unknown error'}`)
    }
  }
}
