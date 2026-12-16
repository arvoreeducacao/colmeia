import { z } from 'zod'
import {
  BundleError,
  type BundleErrorCode,
  bundleErrorCodes,
  readPageBundle,
} from '../../../../src/careers/pages/bundle.js'
import {
  cleanupCodes,
  type PageKey,
  type PageSource,
  pageKeySchema,
  pageKeys,
  pageKinds,
} from '../../../../src/careers/pages/types.js'
import { ApiError, fetchJson } from '../../api/fetch-json.js'
import { browserInflate } from './browser-inflate.js'

const kindSchema = z.enum(['public', 'message'])
const cleanupCodeSchema = z.enum(cleanupCodes)

export const pageSummarySchema = z.object({
  page: pageKeySchema,
  kind: kindSchema,
  publishedVersion: z.number().int().nullable(),
  publishedAt: z.string().nullable(),
  latestVersion: z.number().int().nullable(),
  updatedAt: z.string().nullable(),
})
export type PageSummary = z.infer<typeof pageSummarySchema>

export const pagesListSchema = z.object({ persistent: z.boolean(), pages: z.array(pageSummarySchema) })
export type PagesList = z.infer<typeof pagesListSchema>

export const versionViewSchema = z.object({
  number: z.number().int(),
  createdAt: z.string(),
  createdBy: z.object({ id: z.string(), name: z.string().nullable() }),
  published: z.boolean(),
})
export type VersionView = z.infer<typeof versionViewSchema>

export const pageDetailSchema = z.object({
  page: pageKeySchema,
  kind: kindSchema,
  persistent: z.boolean(),
  versions: z.array(versionViewSchema),
  publishedVersion: z.number().int().nullable(),
})
export type PageDetail = z.infer<typeof pageDetailSchema>

export const pageVersionSchema = z.object({
  page: pageKeySchema,
  number: z.number().int(),
  html: z.string(),
  css: z.string(),
  createdBy: z.string(),
  createdAt: z.string(),
})
export type PageVersion = z.infer<typeof pageVersionSchema>

export const cleanSourceSchema = z.object({
  html: z.string(),
  css: z.string(),
  removed: z.array(cleanupCodeSchema),
})
export type CleanSource = z.infer<typeof cleanSourceSchema>

export const savedVersionSchema = z.object({
  version: pageVersionSchema,
  removed: z.array(cleanupCodeSchema),
})
export type SavedVersion = z.infer<typeof savedVersionSchema>

export const uploadedVersionSchema = savedVersionSchema.extend({
  files: z.object({ used: z.array(z.string()), ignored: z.array(z.string()) }),
})
export type UploadedVersion = z.infer<typeof uploadedVersionSchema>

export type UploadRefusal = BundleErrorCode | 'template_syntax'

export class UploadRefused extends Error {
  constructor(
    readonly reason: UploadRefusal,
    readonly files: string[] = [],
  ) {
    super(`upload refused: ${reason}`)
  }
}

const refusalSchema = z.object({
  error: z.string(),
  reason: z.enum(bundleErrorCodes).optional(),
  files: z.array(z.string()).optional(),
})

export const zipAccept = '.zip,application/zip,application/x-zip-compressed'

export const publishedStateSchema = z.object({
  page: pageKeySchema,
  publishedVersion: z.number().int().nullable(),
})

export type PagesClient = {
  list(): Promise<PagesList>
  detail(page: PageKey): Promise<PageDetail>
  version(page: PageKey, number: number): Promise<PageVersion>
  clean(source: PageSource): Promise<CleanSource>
  save(page: PageKey, source: PageSource): Promise<SavedVersion>
  upload(page: PageKey, file: Blob): Promise<UploadedVersion>
  publish(page: PageKey, number: number): Promise<void>
}

export const pagesApiPath = '/api/careers/pages'

export function createHttpPagesClient(
  fetcher: typeof fetch = (input, init) => fetch(input, init),
  basePath = pagesApiPath,
): PagesClient {
  const send = <T extends z.ZodType>(path: string, schema: T, body: unknown) =>
    fetchJson(
      `${basePath}${path}`,
      schema,
      { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) },
      fetcher,
    )
  return {
    list: () => fetchJson(basePath, pagesListSchema, {}, fetcher),
    detail: (page) => fetchJson(`${basePath}/${page}`, pageDetailSchema, {}, fetcher),
    version: (page, number) =>
      fetchJson(`${basePath}/${page}/versions/${number}`, pageVersionSchema, {}, fetcher),
    clean: (source) => send('/clean', cleanSourceSchema, source),
    save: (page, source) => send(`/${page}/versions`, savedVersionSchema, source),
    async upload(page, file) {
      const path = `${basePath}/${page}/versions`
      const response = await fetcher(path, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { accept: 'application/json', 'content-type': 'application/zip' },
        body: file,
      })
      const body: unknown = await response.json().catch(() => null)
      if (response.status === 413) throw new UploadRefused('too_large')
      if (response.status === 422) {
        const refusal = refusalSchema.safeParse(body)
        if (refusal.success && refusal.data.error === 'template_syntax')
          throw new UploadRefused('template_syntax')
        if (refusal.success && refusal.data.reason)
          throw new UploadRefused(refusal.data.reason, refusal.data.files ?? [])
      }
      if (!response.ok) throw new ApiError(response.status, path)
      return uploadedVersionSchema.parse(body)
    },
    async publish(page, number) {
      await send(`/${page}/publish`, publishedStateSchema, { version: number })
    },
  }
}

const exampleChecks: [CleanSource['removed'][number], RegExp][] = [
  ['script', /<script\b[\s\S]*?<\/script>/gi],
  ['event_handler', /\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi],
  ['inline_style', /\sstyle\s*=\s*("[^"]*"|'[^']*')/gi],
]

export function exampleClean(source: PageSource): CleanSource {
  const removed: CleanSource['removed'] = []
  let html = source.html
  for (const [code, pattern] of exampleChecks) {
    const next = html.replace(pattern, '')
    if (next !== html) removed.push(code)
    html = next
  }
  return { html, css: source.css.replace(/@import[^;]*;?/gi, ''), removed }
}

export type ExamplePagesClient = PagesClient & { versions: Map<PageKey, PageVersion[]> }

export function createExamplePagesClient(now: () => Date = () => new Date()): ExamplePagesClient {
  const versions = new Map<PageKey, PageVersion[]>()
  const published = new Map<PageKey, number>()
  const authorId = 'example-person'
  const listOf = (page: PageKey) => versions.get(page) ?? []
  const save = async (page: PageKey, source: PageSource) => {
    const clean = exampleClean(source)
    const version: PageVersion = {
      page,
      number: (listOf(page).at(-1)?.number ?? 0) + 1,
      html: clean.html,
      css: clean.css,
      createdBy: authorId,
      createdAt: now().toISOString(),
    }
    versions.set(page, [...listOf(page), version])
    return { version: structuredClone(version), removed: clean.removed }
  }
  return {
    versions,
    async list() {
      return {
        persistent: false,
        pages: pageKeys.map((page) => {
          const latest = listOf(page).at(-1)
          return {
            page,
            kind: pageKinds[page],
            publishedVersion: published.get(page) ?? null,
            publishedAt: null,
            latestVersion: latest?.number ?? null,
            updatedAt: latest?.createdAt ?? null,
          }
        }),
      }
    },
    async detail(page) {
      return {
        page,
        kind: pageKinds[page],
        persistent: false,
        publishedVersion: published.get(page) ?? null,
        versions: [...listOf(page)].reverse().map((version) => ({
          number: version.number,
          createdAt: version.createdAt,
          createdBy: { id: authorId, name: 'Pessoa Exemplo' },
          published: published.get(page) === version.number,
        })),
      }
    },
    async version(page, number) {
      const found = listOf(page).find((version) => version.number === number)
      if (!found) throw new ApiError(404, `${pagesApiPath}/${page}/versions/${number}`)
      return structuredClone(found)
    },
    async clean(source) {
      return exampleClean(source)
    },
    save,
    async upload(page, file) {
      const bytes = new Uint8Array(await file.arrayBuffer())
      const bundle = await readPageBundle(bytes, browserInflate).catch((error: unknown) => {
        if (error instanceof BundleError) throw new UploadRefused(error.code, error.files)
        throw error
      })
      return { ...(await save(page, bundle.source)), files: bundle.files }
    },
    async publish(page, number) {
      if (!listOf(page).some((version) => version.number === number)) {
        throw new ApiError(404, `${pagesApiPath}/${page}/publish`)
      }
      published.set(page, number)
    },
  }
}

export type PagesSource = { client: PagesClient; example: boolean }

export function pagesSource(mode: string | undefined, dev: boolean): PagesSource {
  const resolved = mode ?? (dev ? 'example' : 'live')
  return resolved === 'example'
    ? { client: createExamplePagesClient(), example: true }
    : { client: createHttpPagesClient(), example: false }
}
