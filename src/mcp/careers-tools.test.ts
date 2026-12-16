import { describe, expect, it } from 'vitest'
import { people } from '../core/fixtures.js'
import { base, mcpHarness as setup } from './harness.js'

describe('careers page tools', () => {
  it('marks publishing as an action that changes what people see', async () => {
    const { rpc } = setup()
    const { body } = await rpc(people.peopleTeam, 'tools/list')
    const tools = body.result?.tools as { name: string; annotations: object }[]
    expect(tools.find((tool) => tool.name === 'publish_careers_page')?.annotations).toMatchObject({
      destructiveHint: true,
      readOnlyHint: false,
    })
  })

  it('keeps careers pages to the people team', async () => {
    const { call } = setup()
    const result = await call(people.analyst, 'list_careers_pages')
    expect(result).toMatchObject({ isError: true, data: { error: 'forbidden' } })
    const save = await call(people.analyst, 'save_careers_page_version', {
      page: 'careers',
      html: '<p>x</p>',
      css: '',
    })
    expect(save.data.error).toBe('forbidden')
  })

  it('saves, previews and publishes a careers page from HTML and CSS', async () => {
    const { call } = setup()
    const saved = await call(people.peopleTeam, 'save_careers_page_version', {
      page: 'careers',
      html: '<h1>{{headline}}</h1><script>alert(1)</script>',
      css: 'h1 { color: #23306b; }',
    })
    expect(saved.data).toMatchObject({
      page: 'careers',
      version: 1,
      removed: ['script'],
      published: false,
      editorUrl: `${base}/pages/careers`,
    })
    const preview = await call(people.peopleTeam, 'preview_careers_page', { page: 'careers', version: 1 })
    expect(preview.data.document).toContain('<h1>Construa com a gente, com IA do seu lado.</h1>')
    expect(preview.data.document).toContain("default-src 'none'")
    expect(preview.data.document).not.toContain('<script>')
    const published = await call(people.peopleTeam, 'publish_careers_page', { page: 'careers', version: 1 })
    expect(published.data).toMatchObject({ page: 'careers', publishedVersion: 1 })
    const page = await call(people.peopleTeam, 'get_careers_page', { page: 'careers' })
    expect(page.data).toMatchObject({
      publishedVersion: 1,
      source: { number: 1, css: 'h1 { color: #23306b; }' },
    })
  })

  it('previews unsaved HTML and reports template errors', async () => {
    const { call } = setup()
    const draft = await call(people.peopleTeam, 'preview_careers_page', {
      page: 'invite',
      html: '<p style="color:red">Oi, {{candidateName}}</p>',
      css: '',
    })
    expect(draft.data).toMatchObject({ version: null, removed: ['inline_style'] })
    expect(draft.data.document).toContain('<p>Oi, Pessoa Exemplo</p>')
    const broken = await call(people.peopleTeam, 'save_careers_page_version', {
      page: 'careers',
      html: '{{#openings}}<p>sem fim</p>',
      css: '',
    })
    expect(broken).toMatchObject({ isError: true, data: { error: 'template_syntax' } })
    const neither = await call(people.peopleTeam, 'preview_careers_page', { page: 'careers' })
    expect(neither.data.error).toBe('version_or_html_required')
  })

  it('describes the page format for whoever builds the page', async () => {
    const { call } = setup()
    const format = await call(people.analyst, 'get_careers_page_format', { page: 'opening' })
    expect(format.data.pages).toHaveLength(1)
    expect(format.data.pages[0]).toMatchObject({ page: 'opening', kind: 'public' })
    expect(Object.keys(format.data.pages[0].fields)).toContain('applyUrl')
    expect(format.data.rules.limits).toEqual({
      htmlCharacters: 200_000,
      cssCharacters: 100_000,
      requestBytes: 400_000,
    })
  })
})
