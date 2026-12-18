import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { evidenceSourcesSchema, exampleEvidenceSources, saveEvidenceSources } from './api.js'
import { EvidenceSourcesCard } from './evidence-sources.js'

const render = (scope: 'company' | 'team', view = exampleEvidenceSources()) =>
  renderToStaticMarkup(<EvidenceSourcesCard view={view} scope={scope} onSaved={() => {}} />)

describe('the evidence sources card', () => {
  it('parses what the server sends', () => {
    expect(evidenceSourcesSchema.safeParse(exampleEvidenceSources()).success).toBe(true)
  })

  it('lists the four sources and says which one is not linked yet', () => {
    const html = render('company')
    for (const name of ['Zum-Zum', 'Slack', 'GitHub', 'Própolis']) expect(html).toContain(name)
    expect(html.match(/Ainda não ligada/g)).toHaveLength(1)
    expect(html.match(/role="checkbox" aria-checked="true"/g)).toHaveLength(4)
    expect(html).not.toContain('disabled=""')
    expect(html).not.toContain('Usar a da empresa')
  })

  it('locks the company choice for someone outside the people team', () => {
    const view = exampleEvidenceSources()
    const html = render('company', { ...view, company: { ...view.company, editable: false } })
    expect(html.match(/disabled=""/g)).toHaveLength(4)
  })

  it('shows the team using the company choice until the leader picks its own', () => {
    const view = exampleEvidenceSources()
    const inheriting = render('team', { ...view, company: { sources: ['zumzum'], editable: false } })
    expect(inheriting).toContain('Usar a da empresa')
    expect(inheriting.match(/role="checkbox" aria-checked="true"/g)).toHaveLength(1)
    expect(inheriting.match(/disabled=""/g)).toHaveLength(4)
    const own = render('team', { ...view, team: { sources: ['slack', 'github'], editable: true } })
    expect(own.match(/role="checkbox" aria-checked="true"/g)).toHaveLength(2)
    expect(own).not.toContain('disabled=""')
  })

  it('sends the scope and the sources to the server', async () => {
    const calls: { url: string; body: unknown }[] = []
    const fetcher = (async (url: string, init: RequestInit) => {
      calls.push({ url, body: JSON.parse(String(init.body)) })
      return new Response(JSON.stringify(exampleEvidenceSources()), { status: 200 })
    }) as typeof fetch
    await saveEvidenceSources('team', null, fetcher)
    await saveEvidenceSources('company', ['zumzum', 'github'], fetcher)
    expect(calls).toEqual([
      { url: '/api/evidence-sources/team', body: { sources: null } },
      { url: '/api/evidence-sources/company', body: { sources: ['zumzum', 'github'] } },
    ])
  })
})
