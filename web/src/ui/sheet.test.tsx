import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { Sheet, syncSheet } from './sheet.js'

function fakeDialog(open: boolean, modal = true) {
  const calls: string[] = []
  const dialog = {
    open,
    showModal: modal
      ? () => {
          calls.push('showModal')
          dialog.open = true
        }
      : undefined,
    close: () => {
      calls.push('close')
      dialog.open = false
    },
    setAttribute: (name: string) => {
      calls.push(`set ${name}`)
      dialog.open = true
    },
  }
  return { dialog, calls }
}

describe('Sheet', () => {
  it('names the dialog with its title and offers a labelled close button', () => {
    const html = renderToStaticMarkup(
      <Sheet open title="Pedir uma vaga" description="A IA monta o rascunho." onClose={() => {}}>
        <p>conteúdo</p>
      </Sheet>,
    )
    expect(html).toMatch(/<dialog class="e-sheet" aria-labelledby="([^"]+)" aria-describedby="([^"]+)">/)
    expect(html).toMatch(/<h2 id="([^"]+)" class="e-h2">Pedir uma vaga<\/h2>/)
    expect(html).toContain('<p id=')
    expect(html).toContain('A IA monta o rascunho.')
    expect(html).toMatch(/<button type="button" class="e-sheet-close" aria-label="Fechar" title="Fechar">/)
    expect(html).toContain('<div class="e-sheet-body"><p>conteúdo</p></div>')
  })

  it('renders nothing inside while closed, so the form starts clean each time', () => {
    const html = renderToStaticMarkup(
      <Sheet open={false} title="Pedir uma vaga" onClose={() => {}}>
        <p>conteúdo</p>
      </Sheet>,
    )
    expect(html).not.toContain('conteúdo')
    expect(html).not.toContain('aria-describedby')
  })

  it('opens as a modal and closes through the dialog', () => {
    const closed = fakeDialog(false)
    syncSheet(closed.dialog, true)
    syncSheet(closed.dialog, true)
    expect(closed.calls).toEqual(['showModal'])
    syncSheet(closed.dialog, false)
    syncSheet(closed.dialog, false)
    expect(closed.calls).toEqual(['showModal', 'close'])
  })

  it('falls back to the open attribute where showModal does not exist', () => {
    const { dialog, calls } = fakeDialog(false, false)
    syncSheet(dialog, true)
    expect(calls).toEqual(['set open'])
  })
})

describe('sheet size', () => {
  it('takes the height of its content at the right edge, up to the window height', () => {
    const css = readFileSync(join(import.meta.dirname, 'ui.css'), 'utf8')
    const start = css.indexOf('\n.e-sheet {')
    expect(start).toBeGreaterThan(-1)
    const rule = css.slice(start, css.indexOf('}', start))
    expect(rule).toContain('inset: 8px 8px auto auto;')
    expect(rule).toContain('height: auto;')
    expect(rule).toContain('max-height: calc(100dvh - 16px);')
    expect(rule).not.toContain('height: 100dvh;')
  })
})
