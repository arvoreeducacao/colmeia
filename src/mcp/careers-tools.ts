import { z } from 'zod'
import { maxCssLength, maxHtmlLength, type PageKey, pageKeys, pageKinds } from '../careers/pages/types.js'
import { pageFormat, pageRules, renderPreview } from './careers-format.js'
import { type ApiCall, defineTool, fromApi, type ToolOutcome } from './tools.js'

const page = z.enum(pageKeys).describe('careers, opening, feedback, offer or invite')
const version = z.number().int().positive()
const html = z.string().max(maxHtmlLength).describe('Body of the page as a Mustache template (index.html)')
const css = z.string().max(maxCssLength).describe('Every style of the page (styles.css)')

type Source = { number: number | null; html: string; css: string; removed: string[] }

const editorUrl = (baseUrl: string, key: PageKey) => `${baseUrl.replace(/\/$/, '')}/pages/${key}`

async function readVersion(api: ApiCall, key: PageKey, number: number): Promise<Source | ToolOutcome> {
  const answer = await api('GET', `/careers/pages/${key}/versions/${number}`)
  if (answer.status !== 200) return fromApi(answer)
  const body = answer.body as { html: string; css: string }
  return { number, html: body.html, css: body.css, removed: [] }
}

const isOutcome = (value: Source | ToolOutcome): value is ToolOutcome => 'ok' in value

export const careersTools = [
  defineTool({
    name: 'get_careers_page_format',
    title: 'Careers page format',
    description:
      'Returns how a careers page is built: the two files (HTML body as a Mustache template and CSS), the data fields each page receives with sample values, what is removed, and the size limits. Read it before writing a page.',
    input: z.object({ page: page.optional().describe('One page, or every page when empty') }),
    readOnly: true,
    async run(_context, input) {
      const keys = input.page ? [input.page] : [...pageKeys]
      return { ok: true, data: { rules: pageRules, pages: keys.map(pageFormat) } }
    },
  }),
  defineTool({
    name: 'list_careers_pages',
    title: 'List careers pages',
    description:
      'Lists the careers pages (the public list of openings, the opening page and the messages to candidates) with the published and the latest version of each. People team only.',
    input: z.object({}),
    readOnly: true,
    async run({ api }) {
      return fromApi(await api('GET', '/careers/pages'))
    },
  }),
  defineTool({
    name: 'get_careers_page',
    title: 'Careers page',
    description:
      'Returns one careers page: its versions, which one is published, and the HTML and CSS of the version asked for (the published one, or the latest when none is published). People team only.',
    input: z.object({ page, version: version.optional() }),
    readOnly: true,
    async run({ api, baseUrl }, input) {
      const answer = await api('GET', `/careers/pages/${input.page}`)
      if (answer.status !== 200) return fromApi(answer)
      const detail = answer.body as { publishedVersion: number | null; versions: { number: number }[] }
      const latest = detail.versions.reduce<number | null>(
        (top, item) => (top === null || item.number > top ? item.number : top),
        null,
      )
      const number = input.version ?? detail.publishedVersion ?? latest
      const source = number === null ? null : await readVersion(api, input.page, number)
      if (source && isOutcome(source)) return source
      return {
        ok: true,
        data: {
          ...detail,
          source: source ? { number: source.number, html: source.html, css: source.css } : null,
          editorUrl: editorUrl(baseUrl, input.page),
        },
      }
    },
  }),
  defineTool({
    name: 'save_careers_page_version',
    title: 'Save a careers page version',
    description:
      'Saves HTML and CSS as a new version of a careers page, without publishing it. Colmeia removes what pages cannot have and lists it in "removed". Preview it with preview_careers_page and publish it with publish_careers_page. People team only.',
    input: z.object({ page, html, css }),
    readOnly: false,
    async run({ api, baseUrl }, input) {
      const answer = await api('POST', `/careers/pages/${input.page}/versions`, {
        html: input.html,
        css: input.css,
      })
      if (answer.status !== 201) return fromApi(answer)
      const saved = answer.body as { version: { number: number; createdAt: string }; removed: string[] }
      return {
        ok: true,
        data: {
          page: input.page,
          version: saved.version.number,
          createdAt: saved.version.createdAt,
          removed: saved.removed,
          published: false,
          editorUrl: editorUrl(baseUrl, input.page),
        },
      }
    },
  }),
  defineTool({
    name: 'preview_careers_page',
    title: 'Preview a careers page',
    description:
      'Renders a careers page with sample data and returns the whole HTML document, as the page will look. Pass a saved version, or HTML and CSS to preview before saving (nothing is stored). People team only.',
    input: z.object({
      page,
      version: version.optional().describe('Saved version to render'),
      html: html.optional(),
      css: css.optional(),
    }),
    readOnly: true,
    async run({ api, baseUrl }, input) {
      let source: Source | ToolOutcome
      if (input.html !== undefined) {
        const answer = await api('POST', '/careers/pages/clean', { html: input.html, css: input.css ?? '' })
        if (answer.status !== 200) return fromApi(answer)
        const clean = answer.body as { html: string; css: string; removed: string[] }
        source = { number: null, ...clean }
      } else if (input.version !== undefined) {
        source = await readVersion(api, input.page, input.version)
      } else {
        return { ok: false, error: 'version_or_html_required' }
      }
      if (isOutcome(source)) return source
      let document: string
      try {
        document = renderPreview(input.page, source)
      } catch (error) {
        return {
          ok: false,
          error: 'template_syntax',
          detail: error instanceof Error ? error.message : String(error),
        }
      }
      return {
        ok: true,
        data: {
          page: input.page,
          kind: pageKinds[input.page],
          version: source.number,
          removed: source.removed,
          sampleData: true,
          document,
          editorUrl: editorUrl(baseUrl, input.page),
        },
      }
    },
  }),
  defineTool({
    name: 'publish_careers_page',
    title: 'Publish a careers page',
    description:
      'Publishes a saved version of a careers page. Public pages change for every visitor at once; message pages change the next messages to candidates. Confirm with the person before publishing. People team only.',
    input: z.object({ page, version }),
    readOnly: false,
    destructive: true,
    async run({ api, baseUrl }, input) {
      const answer = await api('POST', `/careers/pages/${input.page}/publish`, { version: input.version })
      if (answer.status !== 200) return fromApi(answer)
      return { ok: true, data: { ...(answer.body as object), editorUrl: editorUrl(baseUrl, input.page) } }
    },
  }),
]
