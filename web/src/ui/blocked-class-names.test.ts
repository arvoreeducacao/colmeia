import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

const root = join(import.meta.dirname, '..')

const blockedName = /(?<![\w$-])ads?(?:-[\w$-]*)?(?![\w-])/g
const cssClass = /\.(ads?(?:-[\w-]*)?)(?![\w-])/g
const quoted = /(["'`])((?:(?!\1)[^\\]|\\.)*)\1/g

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return files(path)
    const source = /\.(css|tsx)$/.test(path) && !/\.test\.tsx$/.test(path)
    return source ? [path] : []
  })
}

function namesInLine(path: string, line: string): string[] {
  if (path.endsWith('.css')) return [...line.matchAll(cssClass)].map((found) => found[1] ?? '')
  if (!line.includes('className')) return []
  return [...line.matchAll(quoted)].flatMap((found) => (found[2] ?? '').match(blockedName) ?? [])
}

function blockedClassNames(sources: readonly { path: string; text: string }[]): string[] {
  return sources.flatMap(({ path, text }) =>
    text
      .split('\n')
      .flatMap((line, index) => namesInLine(path, line).map((name) => `${path}:${index + 1} ${name}`)),
  )
}

describe('class names that ad blockers hide', () => {
  it('finds ad and ad- class names in styles and in className strings', () => {
    const found = blockedClassNames([
      { path: 'a.css', text: '.ad {\n}\n.ad-main,\n.ads-box > .card {\n}' },
      { path: 'b.tsx', text: '<div className="ad">\n<li className={`ad-step ad-$' + '{look}`}>' },
      { path: 'c.css', text: '.adm-main {\n}\n.address {\n}\n.head-link {\n}\n.load-side {\n}' },
      {
        path: 'd.tsx',
        text: '<div className="adm adm-main">\n<span title="ad-main">\n<p className="lead-in" />',
      },
    ])
    expect(found).toEqual([
      'a.css:1 ad',
      'a.css:3 ad-main',
      'a.css:4 ads-box',
      'b.tsx:1 ad',
      'b.tsx:2 ad-step',
      'b.tsx:2 ad-$',
    ])
  })

  it('keeps web/src free of class names that EasyList and uBlock hide', () => {
    const sources = files(root).map((path) => ({
      path: relative(root, path),
      text: readFileSync(path, 'utf8'),
    }))
    expect(blockedClassNames(sources)).toEqual([])
  })
})
