import { describe, expect, it } from 'vitest'
import { cleanSource } from '../../../../src/careers/pages/cleanup.js'
import { pageKeys } from '../../../../src/careers/pages/types.js'
import { exampleContent, exampleOpenings } from '../../../../src/careers/fixtures.js'
import { examplePage } from './careers-client.js'
import {
  careersTemplateData,
  frameContentSecurityPolicy,
  openingTemplateData,
  pageTemplates,
  renderPageDocument,
} from './page-templates.js'

describe('page templates', () => {
  it('gives every page a starter that renders with its sample and survives the server cleanup', () => {
    for (const page of pageKeys) {
      const { starter, sample } = pageTemplates[page]
      expect(renderPageDocument(starter, sample, page)).not.toBeNull()
      expect(cleanSource(starter).removed).toEqual([])
    }
  })

  it('escapes values, locks the frame down and keeps the CSS inside its tag', () => {
    const document = renderPageDocument(
      { html: '<h1>{{headline}}</h1><a href="{{url}}">x</a>', css: 'h1{color:red}</style><script>' },
      { headline: '<b>"Oi"</b>', url: "x' onclick='y" },
      'Vagas <Exemplo>',
    )
    expect(document).toContain('<h1>&lt;b&gt;&quot;Oi&quot;&lt;&#x2F;b&gt;</h1>')
    expect(document).toContain('href="x&#39; onclick&#x3D;&#39;y"')
    expect(document).toContain(`content="${frameContentSecurityPolicy}"`)
    expect(document).toContain('<base target="_top">')
    expect(document).toContain('<title>Vagas &lt;Exemplo&gt;</title>')
    expect(document).toContain('<style>h1{color:red}style>script></style>')
    expect(frameContentSecurityPolicy).toContain("default-src 'none'")
    expect(frameContentSecurityPolicy).not.toContain('script-src')
  })

  it('returns null for a template that does not close', () => {
    expect(renderPageDocument({ html: '{{#openings}}', css: '' }, {}, 'x')).toBeNull()
  })

  it('fills the careers data with formatted openings and links', () => {
    const data = careersTemplateData(examplePage())
    expect(data).toMatchObject({ company: exampleContent.companyName, openingsCount: exampleOpenings.length })
    const openings = data.openings as { url: string; workplace: string; pay: string | null }[]
    expect(openings[0]?.url).toMatch(/^\/careers\/[a-z0-9-]+$/)
    expect(openings.every((opening) => opening.workplace.length > 0)).toBe(true)
  })

  it('fills the opening data with the apply link and the contract label', () => {
    const opening = exampleOpenings.find((item) => item.contract === 'clt') ?? exampleOpenings[0]
    if (!opening) throw new Error('no example opening')
    const data = openingTemplateData(opening, 'Colmeia Exemplo')
    expect(data).toMatchObject({
      company: 'Colmeia Exemplo',
      title: opening.title,
      applyUrl: `/careers/${opening.slug}/apply`,
      careersUrl: '/careers',
    })
    if (opening.contract === 'clt') expect(data.contract).toBe('CLT')
  })
})
