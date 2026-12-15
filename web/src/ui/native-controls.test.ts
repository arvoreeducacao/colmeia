import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

const root = join(import.meta.dirname, '..')

const nativeControls = [
  { name: 'select', pattern: /<(select|option|optgroup|datalist)[\s>/]/ },
  {
    name: 'date or time input',
    pattern: /\btype=\{?\s*["'`](date|datetime-local|month|week|time)["'`]/,
  },
  { name: 'checkbox input', pattern: /\btype=\{?\s*["'`]checkbox["'`]/ },
  { name: 'radio input', pattern: /\btype=\{?\s*["'`]radio["'`]/ },
  { name: 'range or color input', pattern: /\btype=\{?\s*["'`](range|color)["'`]/ },
  { name: 'element created by hand', pattern: /createElement\(\s*["'`](select|option)["'`]/ },
]

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return sourceFiles(path)
    const source = /\.(ts|tsx)$/.test(path) && !/\.test\.(ts|tsx)$/.test(path)
    return source ? [path] : []
  })
}

function nativeControlsIn(files: readonly { path: string; text: string }[]): string[] {
  return files.flatMap(({ path, text }) =>
    text
      .split('\n')
      .flatMap((line, index) =>
        nativeControls
          .filter((control) => control.pattern.test(line))
          .map((control) => `${path}:${index + 1} ${control.name}`),
      ),
  )
}

describe('native form controls', () => {
  it('finds each kind of native control the web must not use', () => {
    const found = nativeControlsIn([
      { path: 'a.tsx', text: '<select value={x}>\n<option value="1">Um</option>' },
      { path: 'b.tsx', text: '<input type="date" />\n<input type="checkbox" />\n<input type={"radio"} />' },
      { path: 'c.tsx', text: '<input type=\'time\' />\n<input type="range" />' },
      { path: 'd.tsx', text: '<input type="text" />\n<input type="search" />\n<Select options={[]} />' },
    ])
    expect(found).toEqual([
      'a.tsx:1 select',
      'a.tsx:2 select',
      'b.tsx:1 date or time input',
      'b.tsx:2 checkbox input',
      'b.tsx:3 radio input',
      'c.tsx:1 date or time input',
      'c.tsx:2 range or color input',
    ])
  })

  it('keeps web/src free of native selects, date inputs, checkboxes and radios', () => {
    const files = sourceFiles(root).map((path) => ({
      path: relative(root, path),
      text: readFileSync(path, 'utf8'),
    }))
    expect(nativeControlsIn(files)).toEqual([])
  })
})
