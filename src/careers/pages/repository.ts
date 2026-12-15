import { type PageKey, type PageSource, type PageState, type PageVersion, pageKeys } from './types.js'

export type PagesRepository = {
  readonly persistent: boolean
  states(): Promise<PageState[]>
  versions(page: PageKey): Promise<PageVersion[]>
  addVersion(page: PageKey, source: PageSource, createdBy: string, at: Date): Promise<PageVersion>
  publish(page: PageKey, number: number, publishedBy: string, at: Date): Promise<PageState | null>
  published(page: PageKey): Promise<PageVersion | null>
}

export function emptyState(page: PageKey): PageState {
  return {
    page,
    publishedVersion: null,
    publishedBy: null,
    publishedAt: null,
    latestVersion: null,
    updatedAt: null,
  }
}

export function createInMemoryPagesRepository(): PagesRepository {
  const versions = new Map<PageKey, PageVersion[]>()
  const published = new Map<PageKey, { number: number; by: string; at: string }>()
  const stateOf = (page: PageKey): PageState => {
    const list = versions.get(page) ?? []
    const latest = list.at(-1)
    const current = published.get(page)
    return {
      ...emptyState(page),
      publishedVersion: current?.number ?? null,
      publishedBy: current?.by ?? null,
      publishedAt: current?.at ?? null,
      latestVersion: latest?.number ?? null,
      updatedAt: latest?.createdAt ?? null,
    }
  }
  return {
    persistent: false,
    async states() {
      return pageKeys.map(stateOf)
    },
    async versions(page) {
      return [...(versions.get(page) ?? [])].reverse()
    },
    async addVersion(page, source, createdBy, at) {
      const list = versions.get(page) ?? []
      const version: PageVersion = {
        page,
        number: (list.at(-1)?.number ?? 0) + 1,
        html: source.html,
        css: source.css,
        createdBy,
        createdAt: at.toISOString(),
      }
      versions.set(page, [...list, version])
      return version
    },
    async publish(page, number, publishedBy, at) {
      if (!(versions.get(page) ?? []).some((version) => version.number === number)) return null
      published.set(page, { number, by: publishedBy, at: at.toISOString() })
      return stateOf(page)
    },
    async published(page) {
      const current = published.get(page)
      if (!current) return null
      return (versions.get(page) ?? []).find((version) => version.number === current.number) ?? null
    },
  }
}
