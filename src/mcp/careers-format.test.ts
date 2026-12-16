import { describe, expect, it } from 'vitest'
import { pageTemplates } from '../../web/src/features/careers/page-templates.js'
import { pageKeys } from '../careers/pages/types.js'
import { pageFormats, renderPreview } from './careers-format.js'

describe('careers page format', () => {
  it.each(pageKeys)('documents every field the %s page receives on the web', (page) => {
    const format = pageFormats[page]
    expect(Object.keys(format.fields).sort()).toEqual(Object.keys(format.sample).sort())
    expect(format.sample).toEqual(pageTemplates[page].sample)
  })

  it.each(pageKeys)('renders the starter of the %s page like the web editor', (page) => {
    const document = renderPreview(page, pageTemplates[page].starter)
    expect(document.startsWith('<!doctype html>')).toBe(true)
    expect(document).not.toContain('{{')
  })

  it('escapes values and drops markup from the CSS', () => {
    const document = renderPreview('feedback', {
      html: '<p>{{candidateName}}</p>',
      css: 'p { color: red } </style><script>',
    })
    expect(document).toContain('<p>Pessoa Exemplo</p>')
    expect(document).not.toContain('</style><script>')
  })
})
