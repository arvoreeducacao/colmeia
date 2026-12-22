import type { Viewer } from '../../core/types.js'
import { FileUnreadable, readIsolated } from '../../files/isolated.js'
import { isPeopleTeam } from '../../flows/policy.js'
import { BundleError, bundleErrorCodes, bundleLimits } from './bundle.js'
import { cleanSource } from './cleanup.js'
import type { PagesRepository } from './repository.js'
import { type CleanSource, type PageKey, type PageSource, type PageVersion, pageKinds } from './types.js'

export type PagesPeople = {
  getPerson(id: string): Promise<{ name: string; preferredName: string | null } | undefined>
}

export type PagesErrorCode = 'forbidden' | 'not_found'

export class PagesError extends Error {
  constructor(readonly code: PagesErrorCode) {
    super(code)
  }
}

export type VersionView = {
  number: number
  createdAt: string
  createdBy: { id: string; name: string | null }
  published: boolean
}

export class PagesService {
  constructor(
    private readonly repository: PagesRepository,
    private readonly people: PagesPeople,
    private readonly now: () => Date = () => new Date(),
  ) {}

  private guard(viewer: Viewer) {
    if (!isPeopleTeam(viewer)) throw new PagesError('forbidden')
  }

  private async nameOf(id: string): Promise<string | null> {
    const person = await this.people.getPerson(id)
    return person ? (person.preferredName ?? person.name) : null
  }

  async list(viewer: Viewer) {
    this.guard(viewer)
    const states = await this.repository.states()
    return {
      persistent: this.repository.persistent,
      pages: states.map((state) => ({ ...state, kind: pageKinds[state.page] })),
    }
  }

  async detail(viewer: Viewer, page: PageKey) {
    this.guard(viewer)
    const [versions, published] = await Promise.all([
      this.repository.versions(page),
      this.repository.published(page),
    ])
    const names = new Map<string, string | null>()
    for (const id of new Set(versions.map((version) => version.createdBy)))
      names.set(id, await this.nameOf(id))
    const views: VersionView[] = versions.map((version) => ({
      number: version.number,
      createdAt: version.createdAt,
      createdBy: { id: version.createdBy, name: names.get(version.createdBy) ?? null },
      published: published?.number === version.number,
    }))
    return {
      page,
      kind: pageKinds[page],
      persistent: this.repository.persistent,
      versions: views,
      publishedVersion: published?.number ?? null,
    }
  }

  async version(viewer: Viewer, page: PageKey, number: number): Promise<PageVersion> {
    this.guard(viewer)
    const version = (await this.repository.versions(page)).find((item) => item.number === number)
    if (!version) throw new PagesError('not_found')
    return version
  }

  async clean(viewer: Viewer, source: PageSource): Promise<CleanSource> {
    this.guard(viewer)
    return cleanSource(source)
  }

  async save(viewer: Viewer, page: PageKey, source: PageSource) {
    this.guard(viewer)
    const clean = cleanSource(source)
    const version = await this.repository.addVersion(
      page,
      { html: clean.html, css: clean.css },
      viewer.personId,
      this.now(),
    )
    return { version, removed: clean.removed }
  }

  async saveBundle(viewer: Viewer, page: PageKey, bytes: Uint8Array) {
    this.guard(viewer)
    if (bytes.byteLength > bundleLimits.zipBytes) throw new BundleError('too_large')
    const bundle = await readIsolated('page', bytes).catch((error: unknown) => {
      if (!(error instanceof FileUnreadable)) throw error
      const code = bundleErrorCodes.find((known) => known === error.code) ?? 'unsupported'
      throw new BundleError(code, error.files)
    })
    const saved = await this.save(viewer, page, bundle.source)
    return { ...saved, files: bundle.files }
  }

  async publish(viewer: Viewer, page: PageKey, number: number) {
    this.guard(viewer)
    const state = await this.repository.publish(page, number, viewer.personId, this.now())
    if (!state) throw new PagesError('not_found')
    return state
  }

  async publicPage(page: PageKey): Promise<PageSource & { version: number }> {
    if (pageKinds[page] !== 'public') throw new PagesError('not_found')
    const published = await this.repository.published(page)
    if (!published) throw new PagesError('not_found')
    return { html: published.html, css: published.css, version: published.number }
  }

  async messageTemplate(page: PageKey): Promise<PageSource | null> {
    if (pageKinds[page] !== 'message') return null
    const published = await this.repository.published(page)
    return published ? { html: published.html, css: published.css } : null
  }
}
