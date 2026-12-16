import pg from 'pg'

export type LockSession = {
  query(text: string, values?: unknown[]): Promise<{ rows: Array<Record<string, unknown>> }>
  on(event: 'error', listener: (error: Error) => void): unknown
  end(): Promise<void>
}

export type LeadershipOptions = {
  key: number
  connect: () => Promise<LockSession>
  onLead: () => void
  onLost: (error: unknown) => void
  retryMs?: number
  heartbeatMs?: number
  sleep?: (ms: number) => Promise<void>
}

export type Leadership = {
  readonly leading: boolean
  stop(): Promise<void>
}

export const BACKGROUND_LOOPS_LOCK = 7_365_121

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms).unref())

export function connectLockSession(connectionString: string): () => Promise<LockSession> {
  return async () => {
    const client = new pg.Client({ connectionString, keepAlive: true, application_name: 'colmeia-leader' })
    await client.connect()
    return client
  }
}

export function runAsLeader(options: LeadershipOptions): Leadership {
  const retryMs = options.retryMs ?? 5_000
  const heartbeatMs = options.heartbeatMs ?? 30_000
  const sleep = options.sleep ?? wait
  let stopped = false
  let leading = false
  let session: LockSession | null = null
  let heartbeat: ReturnType<typeof setInterval> | null = null

  const lose = (error: unknown) => {
    if (stopped || !leading) return
    leading = false
    if (heartbeat) clearInterval(heartbeat)
    heartbeat = null
    options.onLost(error)
  }

  const closeSession = async () => {
    const current = session
    session = null
    await current?.end().catch(() => undefined)
  }

  const acquire = async () => {
    while (!stopped) {
      try {
        if (!session) {
          session = await options.connect()
          session.on('error', (error) => {
            if (leading) lose(error)
            else void closeSession()
          })
        }
        const result = await session.query('SELECT pg_try_advisory_lock($1) AS locked', [options.key])
        if (result.rows[0]?.locked === true) {
          if (stopped) return
          leading = true
          const held = session
          heartbeat = setInterval(() => {
            held.query('SELECT 1').catch(lose)
          }, heartbeatMs)
          heartbeat.unref?.()
          options.onLead()
          return
        }
      } catch (error) {
        console.warn('leader lock attempt failed', error instanceof Error ? error.message : error)
        await closeSession()
      }
      await sleep(retryMs)
    }
  }

  void acquire()

  return {
    get leading() {
      return leading
    },
    async stop() {
      stopped = true
      leading = false
      if (heartbeat) clearInterval(heartbeat)
      heartbeat = null
      await closeSession()
    },
  }
}
