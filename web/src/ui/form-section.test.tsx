import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { FormSection } from './form-section.js'

describe('FormSection', () => {
  it('names the region with its title and keeps the text beside the fields', () => {
    const html = renderToStaticMarkup(
      <FormSection title="Datas" text="Uma depois da outra">
        <input />
      </FormSection>,
    )
    const id = html.match(/<h3 id="([^"]+)">Datas<\/h3>/)?.[1]
    expect(id).toBeTruthy()
    expect(html).toContain(`aria-labelledby="${id}"`)
    expect(html).toContain('<p>Uma depois da outra</p>')
  })

  it('leaves the paragraph out when there is nothing to explain', () => {
    const html = renderToStaticMarkup(
      <FormSection title="Datas" level={2}>
        <input />
      </FormSection>,
    )
    expect(html).toContain('<h2')
    expect(html).not.toContain('<p>')
  })
})
