import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { ResourceView } from './resource-view.js'
import { Skeleton, skeletonShapes } from './skeleton.js'

const error = { title: 'Erro', text: 'Tente de novo', retry: 'Tentar' }

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return sourceFiles(path)
    return path.endsWith('.tsx') && !path.endsWith('.test.tsx') ? [path] : []
  })
}

describe('Skeleton', () => {
  it.each(skeletonShapes)('announces the %s shape to screen readers and hides its bones', (shape) => {
    const html = renderToStaticMarkup(<Skeleton shape={shape} label="Carregando as pessoas" />)
    expect(html).toContain('role="status"')
    expect(html).toContain('aria-busy="true"')
    expect(html).toContain('<span class="e-visually-hidden">Carregando as pessoas</span>')
    expect(html).toContain('<span class="sk-bones" aria-hidden="true">')
    expect(html).toContain(`sk-${shape}-wrap`)
  })

  it('draws one bone row per expected table row', () => {
    const html = renderToStaticMarkup(<Skeleton shape="table" label="Carregando" rows={3} />)
    expect(html.match(/class="sk-table-row"/g)).toHaveLength(3)
  })

  it('draws one card per expected card', () => {
    const html = renderToStaticMarkup(<Skeleton shape="cards" label="Carregando" rows={4} />)
    expect(html.match(/class="sk-card"/g)).toHaveLength(4)
  })

  it('draws the form with four fields unless the screen asks for another number', () => {
    const fields = (rows?: number) =>
      renderToStaticMarkup(<Skeleton shape="form" label="Carregando" rows={rows} />).match(
        /class="sk-field"/g,
      )?.length ?? 0
    expect(fields()).toBe(4)
    expect(fields(1)).toBe(1)
    expect(fields(0)).toBe(0)
  })

  it('keeps six rows by default for the other shapes', () => {
    const html = renderToStaticMarkup(<Skeleton shape="table" label="Carregando" />)
    expect(html.match(/class="sk-table-row"/g)).toHaveLength(6)
  })

  it('draws one bone line per expected list row', () => {
    const html = renderToStaticMarkup(<Skeleton shape="list" label="Carregando" rows={2} />)
    expect(html.match(/class="sk-list-row"/g)).toHaveLength(2)
  })

  it('leaves the page body blank while the app starts, so no route flashes a table it does not have', () => {
    const html = renderToStaticMarkup(<Skeleton shape="shell" label="Carregando" />)
    expect(html).toContain('class="sk-shell-top"')
    expect(html).toContain('<span class="sk-shell-body"></span>')
    expect(html).not.toContain('sk-table')
  })

  it('draws the heading, the numbers, the tabs, the filters and the side column only when the screen has them', () => {
    const bare = renderToStaticMarkup(<Skeleton shape="table" label="Carregando" />)
    const full = renderToStaticMarkup(
      <Skeleton shape="table" label="Carregando" heading stats={4} tabs filters aside />,
    )
    for (const part of ['sk-heading', 'sk-stats', 'sk-tabs', 'sk-filters', 'sk-aside']) {
      expect(bare).not.toContain(`class="${part}"`)
      expect(full).toContain(`class="${part}"`)
    }
    expect(full.match(/class="sk-stats-item"/g)).toHaveLength(4)
  })

  it('draws the columns the ready table has and the photo only in lists of people', () => {
    const accounts = renderToStaticMarkup(<Skeleton shape="table" label="Carregando" rows={1} columns={5} />)
    const people = renderToStaticMarkup(<Skeleton shape="table" label="Carregando" rows={1} avatar />)
    expect(accounts.match(/sk-table-fact/g)).toHaveLength(4)
    expect(accounts).not.toContain('sk-round')
    expect(people).toContain('sk-round')
  })

  it('keeps the visible text out of the skeleton so only the label is read', () => {
    const html = renderToStaticMarkup(<Skeleton shape="person" label="Carregando a pessoa" />)
    const visible = html.replace(/<span class="e-visually-hidden">[^<]*<\/span>/, '').replace(/<[^>]+>/g, '')
    expect(visible).toBe('')
  })
})

describe('ResourceView', () => {
  it('shows the skeleton of the screen while the data loads', () => {
    const html = renderToStaticMarkup(
      <ResourceView
        resource={{ status: 'loading' }}
        loading="Carregando o organograma"
        shape="chart"
        filters
        error={error}
      >
        {() => <p>pronto</p>}
      </ResourceView>,
    )
    expect(html).toContain('sk-chart-wrap')
    expect(html).toContain('class="sk-filters"')
    expect(html).toContain('Carregando o organograma')
    expect(html).not.toContain('pronto')
  })

  it('shows the data once it is ready', () => {
    const html = renderToStaticMarkup(
      <ResourceView
        resource={{ status: 'ready', data: 'ok' }}
        loading="Carregando"
        shape="table"
        error={error}
      >
        {(data) => <p>{data}</p>}
      </ResourceView>,
    )
    expect(html).toBe('<p>ok</p>')
  })

  it('keeps the previous data while the next one loads and shows a quiet busy bar', () => {
    const html = renderToStaticMarkup(
      <ResourceView
        resource={{ status: 'ready', data: 'antes', refreshing: true }}
        loading="Carregando"
        shape="table"
        error={error}
      >
        {(data) => <p>{data}</p>}
      </ResourceView>,
    )
    expect(html).toBe('<p>antes</p><span class="e-busy-bar" aria-hidden="true"></span>')
    expect(html).not.toContain('sk-table')
  })
})

describe('loading states across the web', () => {
  it('never shows a bare loading text instead of a skeleton', () => {
    const root = join(import.meta.dirname, '..')
    const bare = sourceFiles(root).filter((file) =>
      /role="status"[^>]*>\s*\{[\w.]*\bloading\}/.test(readFileSync(file, 'utf8')),
    )
    expect(bare).toEqual([])
  })
})
