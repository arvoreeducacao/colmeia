import { z } from 'zod'
import { GITHUB_API, type GitHubReaderConfig, githubHeaders, installationToken } from '../accounts/github.js'
import { getJson } from '../accounts/http.js'
import type { InternalUsersConfig } from '../accounts/internal-users.js'
import type { WorkItem } from './model.js'

export type WorkPerson = { id: string; workEmail: string }

export type WorkReader = {
  source: WorkItem['source']
  available(): Promise<boolean>
  workOf(person: WorkPerson, from: string, to: string): Promise<WorkItem[]>
}

const WORK_PERMISSIONS = { members: 'read', pull_requests: 'read', contents: 'read' } as const
const TOKEN_MS = 50 * 60 * 1000
const REFUSED_MS = 10 * 60 * 1000
const PAGE = 50

const searchSchema = z.object({
  items: z.array(
    z.object({
      title: z.string(),
      html_url: z.string(),
      repository_url: z.string(),
      closed_at: z.string().nullable(),
      updated_at: z.string(),
      pull_request: z.object({ merged_at: z.string().nullable().optional() }).optional(),
    }),
  ),
})

const repoOf = (url: string) => url.split('/').pop() ?? ''

export function createGitHubWorkReader(deps: {
  config: GitHubReaderConfig
  loginOf(person: WorkPerson): Promise<string | null>
  fetcher?: typeof fetch
  now?: () => number
}): WorkReader {
  const fetcher = deps.fetcher ?? fetch
  const now = deps.now ?? Date.now
  let cached: { token: string; until: number } | null = null
  let refusedUntil = 0

  const token = async (): Promise<string | null> => {
    const auth = deps.config.auth
    if (auth.kind === 'token') return auth.token
    if (cached && cached.until > now()) return cached.token
    if (refusedUntil > now()) return null
    try {
      const fresh = await installationToken(auth, deps.config.org, fetcher, now, { ...WORK_PERMISSIONS })
      cached = { token: fresh, until: now() + TOKEN_MS }
      return fresh
    } catch (error) {
      const status = (error as { status?: number }).status
      if (status === 422 || status === 403) {
        refusedUntil = now() + REFUSED_MS
        return null
      }
      throw error
    }
  }

  const search = async (bearer: string, query: string) => {
    const url = `${GITHUB_API}/search/issues?${new URLSearchParams({ q: query, per_page: String(PAGE), sort: 'updated' })}`
    const { data } = await getJson({
      system: 'github',
      step: 'work search',
      url,
      headers: githubHeaders(bearer),
      schema: searchSchema,
      fetcher,
    })
    return data.items
  }

  return {
    source: 'github',
    async available() {
      return (await token()) !== null
    },
    async workOf(person, from, to) {
      const bearer = await token()
      if (!bearer) return []
      const login = await deps.loginOf(person)
      if (!login || !/^[A-Za-z0-9-]{1,39}$/.test(login)) return []
      const org = `org:${deps.config.org}`
      const [authored, reviewed] = await Promise.all([
        search(bearer, `${org} is:pr author:${login} is:merged merged:${from}..${to}`),
        search(bearer, `${org} is:pr reviewed-by:${login} -author:${login} updated:${from}..${to}`),
      ])
      return [
        ...authored.map(
          (item): WorkItem => ({
            source: 'github',
            kind: 'pull_request',
            at: (item.pull_request?.merged_at ?? item.closed_at ?? item.updated_at).slice(0, 10),
            title: item.title.slice(0, 200),
            place: repoOf(item.repository_url),
            url: item.html_url,
          }),
        ),
        ...reviewed.map(
          (item): WorkItem => ({
            source: 'github',
            kind: 'review',
            at: item.updated_at.slice(0, 10),
            title: item.title.slice(0, 200),
            place: repoOf(item.repository_url),
            url: item.html_url,
          }),
        ),
      ]
    },
  }
}

const propolisSchema = z.object({
  tasks: z.array(
    z.object({
      title: z.string(),
      initiative: z.string(),
      doneAt: z.string(),
      pullRequestUrl: z.string().nullable(),
    }),
  ),
  requests: z.array(
    z.object({ board: z.string(), number: z.number(), title: z.string(), closedAt: z.string() }),
  ),
})

export function createPropolisWorkReader(
  config: InternalUsersConfig,
  fetcher: typeof fetch = fetch,
): WorkReader {
  return {
    source: 'propolis',
    async available() {
      return true
    },
    async workOf(person, from, to) {
      const query = new URLSearchParams({ email: person.workEmail, from, to })
      const { data } = await getJson({
        system: 'propolis',
        step: 'work',
        url: `${config.baseUrl}/internal/colmeia/work?${query}`,
        headers: { ...config.accessHeaders, 'x-api-key': config.apiKey },
        schema: propolisSchema,
        fetcher,
      })
      return [
        ...data.tasks.map(
          (task): WorkItem => ({
            source: 'propolis',
            kind: 'task',
            at: task.doneAt.slice(0, 10),
            title: task.title.slice(0, 200),
            place: task.initiative.slice(0, 120),
            url: task.pullRequestUrl,
          }),
        ),
        ...data.requests.map(
          (request): WorkItem => ({
            source: 'propolis',
            kind: 'request',
            at: request.closedAt.slice(0, 10),
            title: request.title.slice(0, 200),
            place: `${request.board} #${request.number}`.slice(0, 120),
            url: null,
          }),
        ),
      ]
    },
  }
}
