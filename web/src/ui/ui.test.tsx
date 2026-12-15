import { House } from '@phosphor-icons/react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { Avatar } from './avatar.js'
import { Button, ButtonLink } from './button.js'
import { EmptyState } from './empty-state.js'
import { FilterTabs } from './filter-tabs.js'
import { HelpTip } from './help-tip.js'
import { StatusDot } from './status-dot.js'

describe('Button', () => {
  it('is a plain button by default so it never submits a form by accident', () => {
    const html = renderToStaticMarkup(<Button variant="primary">Salvar</Button>)
    expect(html).toContain('type="button"')
    expect(html).toContain('e-btn e-btn-primary')
  })

  it('renders a link with the same look', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <ButtonLink to="/people" size="sm">
          Pessoas
        </ButtonLink>
      </MemoryRouter>,
    )
    expect(html).toContain('href="/people"')
    expect(html).toContain('e-btn e-btn-default e-btn-sm')
  })
})

describe('FilterTabs', () => {
  it('marks the selected tab as pressed and formats counts', () => {
    const html = renderToStaticMarkup(
      <FilterTabs
        label="Filtrar pessoas"
        tabs={[
          { id: 'active', label: 'Ativas', count: 1420 },
          { id: 'away', label: 'Afastadas', count: 3 },
        ]}
        value="away"
        onChange={() => undefined}
      />,
    )
    expect(html).toContain('<legend class="e-visually-hidden">Filtrar pessoas</legend>')
    expect(html).toContain('aria-pressed="false">Ativas<b class="e-num">1.420</b>')
    expect(html).toContain('class="on" aria-pressed="true">Afastadas')
  })
})

describe('HelpTip', () => {
  it('ties the tooltip to the button that opens it', () => {
    const html = renderToStaticMarkup(<HelpTip label="Como contamos" text="Saídas dividido pela média" />)
    const describedBy = /aria-describedby="([^"]+)"/.exec(html)?.[1]
    expect(describedBy).toBeTruthy()
    expect(html).toContain(`role="tooltip" id="${describedBy}"`)
    expect(html).toContain('aria-label="Como contamos"')
  })
})

describe('StatusDot', () => {
  it('is decorative without a label', () => {
    expect(renderToStaticMarkup(<StatusDot status="ok" />)).toContain('aria-hidden="true"')
  })

  it('is announced with a label', () => {
    expect(renderToStaticMarkup(<StatusDot status="risk" label="Em risco" />)).toContain(
      'aria-label="Em risco"',
    )
  })
})

describe('Avatar', () => {
  it('shows initials and hides them from screen readers next to the name', () => {
    expect(renderToStaticMarkup(<Avatar name="Rui Pacheco" />)).toBe(
      '<span class="e-ini e-ini-md" aria-hidden="true">RP</span>',
    )
  })
})

describe('EmptyState', () => {
  it('renders the title, text and action', () => {
    const html = renderToStaticMarkup(
      <EmptyState icon={House} title="Nada aqui" text="Ainda." action={<a href="/">Início</a>} />,
    )
    expect(html).toContain('<h2 class="e-h2">Nada aqui</h2>')
    expect(html).toContain('<p class="e-muted">Ainda.</p>')
    expect(html).toContain('<a href="/">Início</a>')
  })
})
