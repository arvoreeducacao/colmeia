import { House } from '@phosphor-icons/react'
import type { ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { Avatar, AvatarView } from './avatar.js'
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
  it('is a named single choice that marks the selected tab and formats counts', () => {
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
    expect(html).toMatch(/role="radiogroup" aria-label="Filtrar pessoas" class="e-tabs"/)
    expect(html).toMatch(/aria-checked="false"[^>]*>Ativas<b class="e-num">1\.420<\/b>/)
    expect(html).toMatch(/aria-checked="true"[^>]*>Afastadas/)
  })
})

describe('HelpTip', () => {
  it('ties the tooltip to the button that opens it', () => {
    const html = renderToStaticMarkup(<HelpTip label="Como contamos" text="Saídas dividido pela média" />)
    const describedBy = /aria-describedby="([^"]+)"/.exec(html)?.[1]
    expect(describedBy).toBeTruthy()
    expect(html).toContain(
      `<span id="${describedBy}" class="e-visually-hidden">Saídas dividido pela média</span>`,
    )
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

describe('Avatar with a photo', () => {
  it('loads the photo of the person lazily and keeps the initials behind it', () => {
    const html = renderToStaticMarkup(<Avatar name="Rui Pacheco" personId="p-1" />)
    expect(html).toContain('>RP<img')
    expect(html).toContain('src="/api/people/p-1/photo"')
    expect(html).toContain('alt="Rui Pacheco"')
    expect(html).toContain('loading="lazy"')
  })

  it('falls back to the initials when the photo fails to load', () => {
    let failed = 0
    const shown = AvatarView({
      name: 'Rui Pacheco',
      size: 'md',
      photoPath: '/api/people/p-1/photo',
      onPhotoError: () => {
        failed += 1
      },
    })
    const image = (shown.props.children as unknown[])[1] as ReactElement<{ onError: () => void }>
    image.props.onError()
    expect(failed).toBe(1)
    const fallback = renderToStaticMarkup(
      <AvatarView name="Rui Pacheco" size="md" photoPath={null} onPhotoError={() => undefined} />,
    )
    expect(fallback).toBe('<span class="e-ini e-ini-md" aria-hidden="true">RP</span>')
  })

  it('shows only the initials without a person id', () => {
    expect(renderToStaticMarkup(<Avatar name="Rui Pacheco" personId={null} />)).not.toContain('<img')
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
