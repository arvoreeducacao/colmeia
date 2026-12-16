import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { DialogFrame, DialogRoot } from './dialog.js'
import { Sheet } from './sheet.js'

const css = readFileSync(join(import.meta.dirname, 'ui.css'), 'utf8')

function rule(selector: string): string {
  const start = css.indexOf(`\n${selector} {`)
  expect(start).toBeGreaterThan(-1)
  return css.slice(start, css.indexOf('}', start))
}

describe('Dialog', () => {
  it('names the dialog with its title and offers a labelled close button', () => {
    const html = renderToStaticMarkup(
      <DialogRoot open>
        <DialogFrame title="Pedir uma vaga" description="A IA monta o rascunho.">
          <p>conteúdo</p>
        </DialogFrame>
      </DialogRoot>,
    )
    expect(html).toContain('<div role="dialog"')
    expect(html).toMatch(/<h2 id="([^"]+)" class="e-h2">Pedir uma vaga<\/h2>/)
    expect(html).toContain('A IA monta o rascunho.')
    expect(html).toMatch(/<button type="button" class="e-dialog-close" aria-label="Fechar" title="Fechar"/)
    expect(html).toContain('<div class="e-dialog-body"><p>conteúdo</p></div>')
    expect(html).toContain('class="e-dialog e-dialog-center"')
  })

  it('opens at the right edge as a sheet', () => {
    const html = renderToStaticMarkup(
      <DialogRoot open>
        <DialogFrame title="Pedir uma vaga" side="right">
          <p>conteúdo</p>
        </DialogFrame>
      </DialogRoot>,
    )
    expect(html).toContain('class="e-dialog e-dialog-right"')
    expect(html).not.toContain('aria-describedby')
  })

  it('renders nothing while closed, so the form starts clean each time', () => {
    const html = renderToStaticMarkup(
      <Sheet open={false} title="Pedir uma vaga" onClose={() => {}}>
        <p>conteúdo</p>
      </Sheet>,
    )
    expect(html).toBe('')
  })
})

describe('dialog size', () => {
  it('takes the height of its content, up to the window height', () => {
    const base = rule('.e-dialog')
    expect(base).toContain('max-height: calc(100dvh - 16px);')
    expect(base).not.toContain('height: 100dvh;')
    expect(rule('.e-dialog-center')).toContain('width: min(var(--dialog-width, 520px), calc(100vw - 16px));')
    expect(rule('.e-dialog-right')).toContain('inset: 8px 8px auto auto;')
    expect(rule('.e-dialog-right')).toContain('height: auto;')
  })
})
