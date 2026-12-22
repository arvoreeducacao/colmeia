import { describe, expect, it } from 'vitest'
import { formatAddress, parseAddress } from './address.js'
import { treeOf } from './files-panel.js'
import { readShape } from './workspace.js'

const file = (path: string) => ({ path, size: 1, mtime: 1 })

describe('panel shape', () => {
  it('starts open and remembers width and visibility', () => {
    expect(readShape(null)).toEqual({ width: 460, open: true })
    expect(readShape(JSON.stringify({ width: 700, open: false }))).toEqual({ width: 700, open: false })
  })

  it('ignores a damaged record and keeps the width within reach', () => {
    expect(readShape('{')).toEqual({ width: 460, open: true })
    expect(readShape('{"width":"wide","open":true}')).toEqual({ width: 460, open: true })
    expect(readShape('{"width":5000,"open":true}').width).toBe(980)
    expect(readShape('{"width":10,"open":true}').width).toBe(340)
  })
})

describe('file tree', () => {
  it('lists folders before files and children under their folder', () => {
    expect(treeOf([file('b.js'), file('src/z.js'), file('src/lib/a.js'), file('a.js')])).toEqual([
      { path: 'src', dir: true },
      { path: 'src/lib', dir: true },
      { path: 'src/lib/a.js', dir: false },
      { path: 'src/z.js', dir: false },
      { path: 'a.js', dir: false },
      { path: 'b.js', dir: false },
    ])
  })
})

describe('address bar', () => {
  it('shows accents instead of escapes and survives a broken escape', () => {
    expect(formatAddress({ port: 3000, path: '/?q=cora%C3%A7%C3%A3o' })).toBe('localhost:3000/?q=coração')
    expect(formatAddress({ port: 3000, path: '/100%' })).toBe('localhost:3000/100%')
    expect(parseAddress('localhost:3000/?q=coração', null)?.port).toBe(3000)
  })
})
