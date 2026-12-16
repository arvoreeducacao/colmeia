import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { acceptsFile, FileDrop } from './file-drop.js'

describe('file drop', () => {
  it('opens the file picker from a real button tied to the hint, with the native input out of reach', () => {
    const html = renderToStaticMarkup(
      <FileDrop label="Choose a .zip" hint="Up to 2 MB" accept=".zip,application/zip" onFile={() => {}} />,
    )
    const button = html.match(/<button[^>]*>Choose a \.zip<\/button>/)?.[0] ?? ''
    expect(button).toContain('type="button"')
    const described = button.match(/aria-describedby="([^"]+)"/)?.[1]
    expect(described).toBeTruthy()
    expect(html).toContain(`<span id="${described}" class="e-field-hint">Up to 2 MB</span>`)
    expect(html).toMatch(
      /<input class="e-drop-input" type="file" accept="\.zip,application\/zip" tabindex="-1" aria-hidden="true"/,
    )
    expect(html).toContain('Arraste o arquivo para cá')
  })

  it('shows the error and disables the button while it cannot take a file', () => {
    const html = renderToStaticMarkup(
      <FileDrop label="Choose" error="Too big" accept=".zip" disabled onFile={() => {}} />,
    )
    expect(html).toContain('<fieldset class="e-drop off">')
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Choose<\/button>/)
    expect(html).toContain('class="e-field-error"')
    expect(html).toContain('Too big')
  })

  it('takes only the files the accept list names, by extension or type', () => {
    expect(acceptsFile({ name: 'Site.ZIP', type: '' }, '.zip')).toBe(true)
    expect(acceptsFile({ name: 'site', type: 'application/zip' }, '.zip,application/zip')).toBe(true)
    expect(acceptsFile({ name: 'site.rar', type: 'application/vnd.rar' }, '.zip,application/zip')).toBe(false)
    expect(acceptsFile({ name: 'anything.bin', type: '' }, '')).toBe(true)
  })
})
