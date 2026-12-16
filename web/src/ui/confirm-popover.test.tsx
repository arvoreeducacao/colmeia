import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { Button } from './button.js'
import { ConfirmPopover } from './confirm-popover.js'

const css = readFileSync(join(import.meta.dirname, 'form-controls.css'), 'utf8')

function confirmOn(open: boolean) {
  return renderToStaticMarkup(
    <ConfirmPopover
      open={open}
      onOpenChange={() => undefined}
      trigger={<Button>Fechar agora</Button>}
      title="Fechar a pesquisa agora?"
      text="Quem ainda não respondeu não responde mais."
      confirmLabel="Fechar a pesquisa"
      cancelLabel="Voltar"
      onConfirm={() => undefined}
    />,
  )
}

describe('ConfirmPopover', () => {
  it('keeps the button where it is and only marks it as the anchor of a dialog', () => {
    const html = confirmOn(false)
    expect(html).toContain('aria-haspopup="dialog"')
    expect(html).toContain('aria-expanded="false"')
    expect(html).toContain('>Fechar agora</button>')
    expect(html).not.toContain('Fechar a pesquisa agora?')
  })

  it('marks the button as expanded while the question is open', () => {
    expect(confirmOn(true)).toContain('aria-expanded="true"')
  })

  it('paints only the destructive confirm in the risk colour', () => {
    const start = css.indexOf('\n.e-confirm .e-btn-primary.is-danger')
    expect(start).toBeGreaterThan(-1)
    expect(css.slice(start, css.indexOf('}', start))).toContain('background: var(--st-risk)')
  })

  it('floats as a narrow card instead of growing the page header', () => {
    const start = css.indexOf('\n.e-confirm {')
    expect(start).toBeGreaterThan(-1)
    const rule = css.slice(start, css.indexOf('}', start))
    expect(rule).toContain('width: min(360px, calc(100vw - 16px))')
  })
})
