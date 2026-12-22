import type { Role } from '../core/types.js'
import { createGupyClient, type GupyClient, type GupyConfig } from './client.js'
import { runImport } from './importer.js'
import { resumeWindowStart } from './resume.js'
import type { GupyStore, ImportRun } from './store.js'

export const gupyImporterRoles: readonly Role[] = ['admin']
export const gupyReaderRoles: readonly Role[] = ['people_team', 'admin']
export const gupyResumeRoles: readonly Role[] = ['people_team']

const STALE_RUN_MS = 15 * 60 * 1000
const DAY_MS = 24 * 60 * 60 * 1000
const CHECK_MS = 15 * 60 * 1000

export class GupyServiceError extends Error {
  constructor(readonly code: 'off' | 'busy') {
    super(code)
  }
}

export type GupyServiceDeps = {
  store: GupyStore
  config: GupyConfig | null
  client?: GupyClient
  fetch?: typeof fetch
  now?: () => number
  log?: (message: string) => void
}

export class GupyService {
  private ticker: NodeJS.Timeout | null = null
  private running: Promise<void> | null = null
  private readonly client: GupyClient | null

  constructor(private readonly deps: GupyServiceDeps) {
    this.client =
      deps.client ??
      (deps.config
        ? createGupyClient({ token: deps.config.token, baseUrl: deps.config.baseUrl, fetch: deps.fetch })
        : null)
  }

  get enabled(): boolean {
    return this.client !== null
  }

  summary() {
    return this.deps.store.summary().then((summary) => ({ enabled: this.enabled, ...summary }))
  }

  async start(startedBy: string | null): Promise<ImportRun> {
    const client = this.client
    if (!client) throw new GupyServiceError('off')
    const resumeAfterJobId = await this.deps.store.resumePoint()
    const run = await this.deps.store.begin(startedBy, STALE_RUN_MS)
    if (!run) throw new GupyServiceError('busy')
    const log = this.deps.log ?? ((message: string) => console.log(message))
    this.running = runImport({
      client,
      store: this.deps.store,
      log,
      now: this.deps.now,
      onProgress: (counts) => this.deps.store.progress(run.id, counts),
      resumeAfterJobId,
    })
      .then(async (outcome) => {
        await this.deps.store.finish(run.id, outcome.status)
        log(
          `gupy import ${outcome.status}: ${outcome.jobs} jobs, ${outcome.applications} applications, ${outcome.failedJobs} failed jobs`,
        )
      })
      .catch(async (error: unknown) => {
        const message = error instanceof Error ? error.message : 'unknown error'
        log(`gupy import failed: ${message}`)
        await this.deps.store.finish(run.id, 'failed', message).catch(() => undefined)
      })
      .finally(() => {
        this.running = null
      })
    return run
  }

  idle(): Promise<void> {
    return this.running ?? Promise.resolve()
  }

  schedule(intervalMs = CHECK_MS): void {
    if (this.ticker) return
    const now = this.deps.now ?? Date.now
    const tick = async () => {
      const purged = await this.deps.store.purgeResumes(resumeWindowStart(new Date(now())))
      if (purged) console.log(`gupy resumes: ${purged} removed after two years`)
      if (!this.enabled) return
      if (await this.deps.store.interrupted(STALE_RUN_MS)) {
        await this.start(null)
        return
      }
      const last = await this.deps.store.lastFinishedStartAt()
      if (last && now() - last.getTime() < DAY_MS) return
      await this.start(null)
    }
    const run = () =>
      tick().catch((error: unknown) => {
        if (error instanceof GupyServiceError) return
        console.error('gupy scheduled import failed', error instanceof Error ? error.message : error)
      })
    void run()
    this.ticker = setInterval(run, intervalMs)
    this.ticker.unref()
  }

  stop(): void {
    if (this.ticker) clearInterval(this.ticker)
    this.ticker = null
  }
}
