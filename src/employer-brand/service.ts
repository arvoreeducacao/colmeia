import { type AgentActionLog, runAgentStep } from '../agents/actions.js'
import type { ModelGateway, WebResult } from '../agents/gateway.js'
import { escapeSlack } from '../careers/reviews/slack.js'
import type { Viewer } from '../core/types.js'
import { localDate } from '../flows/engine.js'
import type { SlackMessage } from '../slack/web-api.js'
import {
  type Brand,
  canonicalUrl,
  ignored,
  isNews,
  type Mention,
  MIN_THEME_EVIDENCE,
  publishedOn,
  siteOf,
  type Terms,
  termsSchema,
} from './model.js'
import {
  searchOutputSchema,
  searchPrompt,
  searchSystem,
  THEMES_SYSTEM,
  themesOutputSchema,
  themesPrompt,
} from './prompts.js'
import type { EmployerBrandStore, NewMention, Run } from './store.js'

export class EmployerBrandError extends Error {
  constructor(
    readonly code: 'forbidden' | 'not_found' | 'search_off' | 'search_running',
    message: string,
  ) {
    super(message)
  }
}

export type EmployerBrandDeps = {
  store: EmployerBrandStore
  gateway: ModelGateway | null
  actions: AgentActionLog
  post: ((message: SlackMessage) => Promise<unknown>) | null
  reviewsOn: boolean
  company: string
  firstTerms?: Terms
  baseUrl: string
  timeZone?: string
  now?: () => Date
}

const AGENT = 'employer_brand'
const SEARCH_HOUR = 7
const DIGEST_HOUR = 9
const TRIES_A_DAY = 3
const DIGEST_LINES = 5
const STALE_RUN_MS = 15 * 60_000
const WEB_SEARCHES = 8

export function managesEmployerBrand(viewer: Viewer): boolean {
  return viewer.roles.includes('people_team') || viewer.roles.includes('admin')
}

const clip = (text: string, limit: number) =>
  text.trim().length > limit ? `${text.trim().slice(0, limit - 1)}…` : text.trim()

const dayMonth = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}/${day.slice(0, 4)}`

export function digestText(mentions: readonly Mention[], url: string): string {
  const count = mentions.length
  const lines = mentions.slice(0, DIGEST_LINES).map((mention) => {
    const link = `<${escapeSlack(mention.url).replace(/\|/g, '%7C')}|${escapeSlack(mention.title)}>`
    const date = mention.publishedOn ? dayMonth(mention.publishedOn) : 'sem data'
    return `• ${link} · ${escapeSlack(mention.site)} · ${date}`
  })
  const rest = count - lines.length
  return [
    count === 1
      ? '*1 publicação nova fala da empresa como lugar para trabalhar*'
      : `*${count} publicações novas falam da empresa como lugar para trabalhar*`,
    ...lines,
    rest > 0 ? `<${url}|Ver mais ${rest} na Colmeia>` : `<${url}|Abrir na Colmeia>`,
  ].join('\n')
}

export class EmployerBrandService {
  private ticker: ReturnType<typeof setInterval> | null = null

  constructor(private readonly deps: EmployerBrandDeps) {}

  private now(): Date {
    return this.deps.now?.() ?? new Date()
  }

  private get timeZone(): string {
    return this.deps.timeZone ?? 'America/Sao_Paulo'
  }

  private requirePeople(viewer: Viewer): void {
    if (!managesEmployerBrand(viewer))
      throw new EmployerBrandError('forbidden', 'only the people team reads the employer brand')
  }

  private isOpen(run: Run | undefined): boolean {
    return run?.status === 'running' && this.now().getTime() - Date.parse(run.startedAt) < STALE_RUN_MS
  }

  private async searchStatus(): Promise<Brand['sources']['search']> {
    if (!this.deps.gateway) return { state: 'off', lastDoneAt: null }
    const { store } = this.deps
    const [[latest], done] = await Promise.all([store.runs('search', 1), store.lastDone('search')])
    const lastDoneAt = done?.finishedAt ?? null
    if (!latest) return { state: 'never', lastDoneAt }
    if (latest.status === 'running') return { state: this.isOpen(latest) ? 'running' : 'failed', lastDoneAt }
    return { state: latest.status, lastDoneAt }
  }

  async current(viewer: Viewer): Promise<Brand> {
    this.requirePeople(viewer)
    const { store } = this.deps
    const [reviews, mentions, themes, terms, search] = await Promise.all([
      store.reviews(),
      store.mentions(),
      store.themes(),
      store.terms(),
      this.searchStatus(),
    ])
    const shown = mentions.filter((mention) => !ignored(`${mention.title} ${mention.excerpt}`, terms.ignore))
    const live = new Set([
      ...reviews.map((review) => review.id),
      ...shown.filter((mention) => !mention.dismissed).map((mention) => mention.id),
    ])
    const lastReceivedAt = reviews[0]?.receivedAt ?? null
    return {
      reviews,
      mentions: shown,
      themes: themes
        .map((theme) => ({
          ...theme,
          reviewIds: theme.reviewIds.filter((id) => live.has(id)),
          mentionIds: theme.mentionIds.filter((id) => live.has(id)),
        }))
        .filter((theme) => theme.reviewIds.length + theme.mentionIds.length >= MIN_THEME_EVIDENCE),
      terms,
      sources: {
        glassdoor: {
          state: !this.deps.reviewsOn ? 'off' : lastReceivedAt ? 'on' : 'waiting',
          lastReceivedAt,
        },
        search,
      },
      slack: this.deps.post !== null,
    }
  }

  async setRead(viewer: Viewer, id: string, read: boolean): Promise<Brand> {
    this.requirePeople(viewer)
    return this.changed(viewer, await this.deps.store.setRead(id, read ? viewer.personId : null))
  }

  async setMentionDismissed(viewer: Viewer, id: string, dismissed: boolean): Promise<Brand> {
    this.requirePeople(viewer)
    return this.changed(
      viewer,
      await this.deps.store.setMentionDismissed(id, dismissed ? viewer.personId : null),
    )
  }

  async setThemeDismissed(viewer: Viewer, id: string, dismissed: boolean): Promise<Brand> {
    this.requirePeople(viewer)
    return this.changed(
      viewer,
      await this.deps.store.setThemeDismissed(id, dismissed ? viewer.personId : null),
    )
  }

  private changed(viewer: Viewer, found: unknown): Promise<Brand> {
    if (!found) throw new EmployerBrandError('not_found', 'the item does not exist')
    return this.current(viewer)
  }

  async saveTerms(viewer: Viewer, input: unknown): Promise<Brand> {
    this.requirePeople(viewer)
    await this.deps.store.saveTerms(termsSchema.parse(input), viewer.personId)
    return this.current(viewer)
  }

  async requestSearch(viewer: Viewer): Promise<{ brand: Brand; finished: Promise<void> }> {
    this.requirePeople(viewer)
    const { store, gateway } = this.deps
    if (!gateway || !(await store.terms()).search.length)
      throw new EmployerBrandError('search_off', 'there is nothing to search with')
    const [latest] = await store.runs('search', 1)
    if (this.isOpen(latest)) throw new EmployerBrandError('search_running', 'a search is already running')
    const id = await store.startRun('search', this.now())
    const finished = this.runSearch(id)
    return { brand: await this.current(viewer), finished }
  }

  async search(): Promise<void> {
    const { store, gateway } = this.deps
    if (!gateway || !(await store.terms()).search.length) return
    await this.runSearch(await store.startRun('search', this.now()))
  }

  private async runSearch(id: string): Promise<void> {
    const { store } = this.deps
    try {
      const found = await this.findMentions()
      await this.readThemes().catch((error: unknown) =>
        console.error('employer brand themes failed', error instanceof Error ? error.message : error),
      )
      await store.finishRun(id, { status: 'done', found }, this.now())
    } catch (error) {
      const message = (error instanceof Error ? error.message : String(error)).slice(0, 300)
      console.error('employer brand search failed', message)
      await store.finishRun(id, { status: 'failed', error: message }, this.now())
    }
  }

  private async findMentions(): Promise<number> {
    const { store, gateway, actions, company } = this.deps
    if (!gateway) return 0
    const [terms, known] = await Promise.all([store.terms(), store.mentions()])
    const results = new Map<string, WebResult>()
    const output = await runAgentStep(gateway, actions, {
      agent: AGENT,
      action: 'search',
      subjectRef: 'employer_brand:mentions',
      recordedInput: { terms: terms.search.length },
      recordedOutput: (answer) => ({ proposed: answer.mentions.length, results: results.size }),
      call: {
        feature: 'employer_brand_search',
        system: searchSystem(company),
        prompt: searchPrompt(
          terms,
          known.slice(0, 40).map((mention) => mention.url),
        ),
        schema: searchOutputSchema,
        effort: 'medium',
        maxTokens: 8000,
        webSearches: WEB_SEARCHES,
        onWebResults: (found) => {
          for (const result of found) {
            const url = canonicalUrl(result.url)
            if (url) results.set(url, result)
          }
        },
      },
    })
    if (output.mentions.length && !results.size) throw new Error('the search reported no web results')
    const mentions = output.mentions.flatMap((mention): NewMention[] => {
      const url = canonicalUrl(mention.url)
      const result = url ? results.get(url) : undefined
      if (!url || !result) return []
      if (ignored(`${mention.title} ${mention.excerpt} ${result.title}`, terms.ignore)) return []
      return [
        {
          ...siteOf(url),
          url,
          title: clip(mention.title, 160),
          excerpt: clip(mention.excerpt, 400),
          publishedOn: publishedOn(url, result.age, this.now()),
        },
      ]
    })
    return store.addMentions(mentions)
  }

  private async readThemes(): Promise<void> {
    const { store, gateway, actions } = this.deps
    if (!gateway) return
    const [reviews, mentions, themes, terms] = await Promise.all([
      store.reviews(),
      store.mentions(),
      store.themes(),
      store.terms(),
    ])
    const readable = reviews.filter((review) => review.title !== null)
    const shown = mentions.filter(
      (mention) => !mention.dismissed && !ignored(`${mention.title} ${mention.excerpt}`, terms.ignore),
    )
    if (readable.length + shown.length < MIN_THEME_EVIDENCE) return store.replaceThemes([])
    const output = await runAgentStep(gateway, actions, {
      agent: AGENT,
      action: 'read_themes',
      subjectRef: 'employer_brand:themes',
      recordedInput: { reviews: readable.length, mentions: shown.length },
      recordedOutput: (answer) => ({ themes: answer.themes.length }),
      call: {
        feature: 'employer_brand_themes',
        system: THEMES_SYSTEM,
        prompt: themesPrompt(
          readable,
          shown,
          themes.filter((theme) => theme.dismissed).map((theme) => theme.title),
        ),
        schema: themesOutputSchema,
        effort: 'low',
        maxTokens: 4000,
      },
    })
    const reviewIds = new Set(readable.map((review) => review.id))
    const mentionIds = new Set(shown.map((mention) => mention.id))
    await store.replaceThemes(
      output.themes
        .map((theme) => {
          const evidence = [...new Set(theme.evidence)]
          return {
            tone: theme.tone,
            title: clip(theme.title, 90),
            reviewIds: evidence.filter((id) => reviewIds.has(id)),
            mentionIds: evidence.filter((id) => mentionIds.has(id)),
          }
        })
        .filter((theme) => theme.reviewIds.length + theme.mentionIds.length >= MIN_THEME_EVIDENCE),
    )
  }

  private clock(at: Date): { day: string; hour: number; monday: boolean } {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: this.timeZone,
      hour: '2-digit',
      hourCycle: 'h23',
      weekday: 'short',
    }).formatToParts(at)
    const part = (type: string) => parts.find((entry) => entry.type === type)?.value ?? ''
    return {
      day: localDate(at, this.timeZone),
      hour: Number(part('hour')),
      monday: part('weekday') === 'Mon',
    }
  }

  private async searchDue(): Promise<boolean> {
    const { day, hour } = this.clock(this.now())
    if (!this.deps.gateway || hour < SEARCH_HOUR) return false
    const runs = await this.deps.store.runs('search', 20)
    if (this.isOpen(runs[0])) return false
    const today = runs.filter((run) => localDate(new Date(run.startedAt), this.timeZone) === day)
    return !today.some((run) => run.status === 'done') && today.length < TRIES_A_DAY
  }

  async digest(): Promise<number | null> {
    const { store, post, baseUrl } = this.deps
    const { day, hour, monday } = this.clock(this.now())
    if (!post || !monday || hour < DIGEST_HOUR) return null
    const last = await store.lastDone('digest')
    if (last && localDate(new Date(last.startedAt), this.timeZone) === day) return null
    const [mentions, terms, firstSearch] = await Promise.all([
      store.mentionsFoundSince(last?.startedAt ?? new Date(0).toISOString()),
      store.terms(),
      store.firstDone('search'),
    ])
    const news = mentions.filter(
      (mention) =>
        !ignored(`${mention.title} ${mention.excerpt}`, terms.ignore) &&
        isNews(mention, firstSearch?.finishedAt ?? null, this.now()),
    )
    if (news.length) await post({ text: digestText(news, `${baseUrl}/employer-brand`) })
    const id = await store.startRun('digest', this.now())
    await store.finishRun(id, { status: 'done', found: news.length }, this.now())
    return news.length
  }

  async seedTerms(): Promise<void> {
    const { store, firstTerms } = this.deps
    if (!firstTerms) return
    const [terms, runs] = await Promise.all([store.terms(), store.runs('search', 1)])
    if (!terms.search.length && !terms.ignore.length && !runs.length) await store.saveTerms(firstTerms, null)
  }

  async tick(): Promise<void> {
    if (await this.searchDue()) await this.search()
    await this.digest()
  }

  start(intervalMs = 60 * 60 * 1000): void {
    if (this.ticker) return
    const run = () =>
      this.tick().catch((error: unknown) =>
        console.error('employer brand failed', error instanceof Error ? error.message : error),
      )
    void this.seedTerms().then(run, run)
    this.ticker = setInterval(run, intervalMs)
    this.ticker.unref()
  }

  stop(): void {
    if (this.ticker) clearInterval(this.ticker)
    this.ticker = null
  }
}
