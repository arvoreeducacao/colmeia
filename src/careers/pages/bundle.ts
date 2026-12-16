import { maxCssLength, maxHtmlLength, type PageSource } from './types.js'
import { type Inflate, readZip, type ZipEntry, ZipError } from './zip.js'

export const bundleLimits = {
  zipBytes: 2 * 1024 * 1024,
  files: 40,
  htmlBytes: maxHtmlLength,
  cssBytes: maxCssLength,
  assetBytes: 512 * 1024,
  assetsBytes: 1536 * 1024,
} as const

export const bundleErrorCodes = [
  'too_large',
  'not_zip',
  'encrypted',
  'unsupported',
  'unsafe_path',
  'duplicate',
  'too_many_files',
  'missing_index',
  'file_type',
  'file_too_large',
  'assets_too_large',
  'wrong_content',
  'encoding',
  'missing_file',
] as const
export type BundleErrorCode = (typeof bundleErrorCodes)[number]

export class BundleError extends Error {
  constructor(
    readonly code: BundleErrorCode,
    readonly files: string[] = [],
  ) {
    super(`page bundle: ${code}${files.length ? ` (${files.join(', ')})` : ''}`)
  }
}

export type PageBundle = {
  source: PageSource
  files: { used: string[]; ignored: string[] }
}

type AssetType = { mime: string; matches: (data: Uint8Array) => boolean }

const startsWith =
  (...bytes: number[]) =>
  (data: Uint8Array) =>
    bytes.every((byte, index) => data[index] === byte)

const ascii =
  (text: string, at = 0) =>
  (data: Uint8Array) =>
    [...text].every((char, index) => data[at + index] === char.charCodeAt(0))

const looksLikeSvg = (data: Uint8Array) => /<svg[\s>]/i.test(new TextDecoder().decode(data.subarray(0, 4096)))

const jpeg: AssetType = { mime: 'image/jpeg', matches: startsWith(0xff, 0xd8, 0xff) }

export const assetTypes: Record<string, AssetType> = {
  png: { mime: 'image/png', matches: startsWith(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a) },
  jpg: jpeg,
  jpeg,
  gif: { mime: 'image/gif', matches: ascii('GIF8') },
  webp: { mime: 'image/webp', matches: (data) => ascii('RIFF')(data) && ascii('WEBP', 8)(data) },
  svg: { mime: 'image/svg+xml', matches: looksLikeSvg },
  woff2: { mime: 'font/woff2', matches: ascii('wOF2') },
  woff: { mime: 'font/woff', matches: ascii('wOFF') },
}

const ignoredNames = new Set(['thumbs.db', 'desktop.ini'])

function ignored(name: string): boolean {
  const parts = name.split('/')
  if (parts[0] === '__MACOSX') return true
  if (parts.some((part) => part.startsWith('.'))) return true
  return ignoredNames.has((parts.at(-1) ?? '').toLowerCase())
}

function extension(name: string): string {
  const base = name.split('/').at(-1) ?? ''
  const dot = base.lastIndexOf('.')
  return dot > 0 ? base.slice(dot + 1).toLowerCase() : ''
}

function stripWrapper(entries: ZipEntry[]): Map<string, ZipEntry> {
  const names = entries.map((entry) => entry.name)
  const first = names[0]?.split('/')[0]
  const prefix =
    first !== undefined &&
    !names.includes('index.html') &&
    names.every((name) => name.startsWith(`${first}/`))
      ? `${first}/`
      : ''
  const files = new Map<string, ZipEntry>()
  for (const entry of entries) {
    const name = entry.name.slice(prefix.length)
    if (files.has(name)) throw new BundleError('duplicate', [name])
    files.set(name, entry)
  }
  return files
}

function decodeText(data: Uint8Array, name: string): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(data).replace(/^﻿/, '')
  } catch {
    throw new BundleError('encoding', [name])
  }
}

function base64(data: Uint8Array): string {
  let binary = ''
  for (let index = 0; index < data.length; index += 0x8000)
    binary += String.fromCharCode(...data.subarray(index, index + 0x8000))
  return btoa(binary)
}

const schemePattern = /^[a-z][a-z0-9+.-]*:/i

function localReference(value: string): string | null {
  const ref = value.trim()
  if (!ref || ref.startsWith('#') || ref.startsWith('//') || ref.includes('{{') || schemePattern.test(ref))
    return null
  const path = ref.split(/[?#]/)[0] ?? ''
  try {
    return decodeURIComponent(path)
  } catch {
    return path
  }
}

function resolvePath(directory: string, ref: string): string | null {
  const parts = ref.startsWith('/') || !directory ? [] : directory.split('/')
  for (const part of ref.split('/')) {
    if (part === '' || part === '.') continue
    if (part === '..') {
      if (parts.length === 0) return null
      parts.pop()
    } else parts.push(part)
  }
  return parts.join('/')
}

function directoryOf(name: string): string {
  return name.includes('/') ? name.slice(0, name.lastIndexOf('/')) : ''
}

function attribute(tag: string, name: string): string | null {
  const match = tag.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, 'i'))
  return match ? (match[1] ?? match[2] ?? match[3] ?? '') : null
}

const linkTag = /<link\b[^>]*>/gi
const styleBlock = /<style\b[^>]*>([\s\S]*?)<\/style\s*>/gi
const sourceAttribute = /(\s(?:src|srcset)\s*=\s*)(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi
const cssUrl = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)"'\s]+))\s*\)/gi

function bodyOf(document: string): string {
  const body = document.match(/<body\b[^>]*>([\s\S]*?)(?:<\/body\s*>|$)/i)
  if (body) return (body[1] ?? '').trim()
  return document
    .replace(/<!doctype[^>]*>/gi, '')
    .replace(/<head\b[^>]*>[\s\S]*?<\/head\s*>/gi, '')
    .replace(/<\/?html\b[^>]*>/gi, '')
    .trim()
}

export async function readPageBundle(bytes: Uint8Array, inflate: Inflate): Promise<PageBundle> {
  if (bytes.byteLength > bundleLimits.zipBytes) throw new BundleError('too_large')
  let entries: ZipEntry[]
  try {
    entries = readZip(bytes, inflate)
  } catch (error) {
    if (error instanceof ZipError) throw new BundleError(error.code, error.files)
    throw error
  }
  const skipped = entries
    .filter((entry) => !entry.directory && ignored(entry.name))
    .map((entry) => entry.name)
  const files = stripWrapper(entries.filter((entry) => !entry.directory && !ignored(entry.name)))
  if (files.size > bundleLimits.files) throw new BundleError('too_many_files')

  const index = files.get('index.html')
  if (!index) throw new BundleError('missing_index')
  const refused = [...files.keys()].filter(
    (name) => name !== 'index.html' && extension(name) !== 'css' && !assetTypes[extension(name)],
  )
  if (refused.length > 0) throw new BundleError('file_type', refused)

  const cssNames = [...files.keys()].filter((name) => extension(name) === 'css')
  const assetNames = [...files.keys()].filter((name) => assetTypes[extension(name)])
  const sizeOf = (name: string) => files.get(name)?.size ?? 0
  const oversized = [
    ...(index.size > bundleLimits.htmlBytes ? ['index.html'] : []),
    ...assetNames.filter((name) => sizeOf(name) > bundleLimits.assetBytes),
  ]
  if (oversized.length > 0) throw new BundleError('file_too_large', oversized)
  if (cssNames.reduce((total, name) => total + sizeOf(name), 0) > bundleLimits.cssBytes)
    throw new BundleError('file_too_large', cssNames)
  if (assetNames.reduce((total, name) => total + sizeOf(name), 0) > bundleLimits.assetsBytes)
    throw new BundleError('assets_too_large')

  const read = async (name: string) => {
    try {
      return (await files.get(name)?.read()) ?? new Uint8Array()
    } catch (error) {
      if (error instanceof ZipError) throw new BundleError(error.code, error.files.length ? [name] : [])
      throw error
    }
  }

  const used = new Set<string>(['index.html'])
  const missing = new Set<string>()
  const dataUris = new Map<string, string>()
  const lookup = (directory: string, value: string): string | null => {
    const ref = localReference(value)
    if (ref === null) return null
    const path = resolvePath(directory, ref)
    const name =
      path === null
        ? null
        : files.has(path)
          ? path
          : ([...files.keys()].find((key) => key.toLowerCase() === path.toLowerCase()) ?? null)
    if (name === null || !assetTypes[extension(name)]) {
      missing.add(ref)
      return null
    }
    used.add(name)
    return name
  }

  for (const name of assetNames) {
    const data = await read(name)
    const type = assetTypes[extension(name)]
    if (!type?.matches(data)) throw new BundleError('wrong_content', [name])
    dataUris.set(name, `data:${type.mime};base64,${base64(data)}`)
  }

  const inlineCss = (css: string, directory: string) =>
    css.replace(cssUrl, (match, double?: string, single?: string, bare?: string) => {
      const name = lookup(directory, double ?? single ?? bare ?? '')
      return name ? `url("${dataUris.get(name)}")` : match
    })

  let document = decodeText(await read('index.html'), 'index.html')
  const linked: string[] = []
  document = document.replace(linkTag, (tag) => {
    const rel = (attribute(tag, 'rel') ?? '').toLowerCase().split(/\s+/)
    const href = attribute(tag, 'href')
    const ref = href === null ? null : localReference(href)
    if (!rel.includes('stylesheet') || ref === null) return tag
    const path = resolvePath('', ref)
    if (path === null || !cssNames.includes(path)) {
      missing.add(ref)
      return ''
    }
    if (!linked.includes(path)) linked.push(path)
    return ''
  })
  const blocks: string[] = []
  document = document.replace(styleBlock, (_block, css: string) => {
    blocks.push(css.trim())
    return ''
  })

  const sheets: string[] = []
  for (const name of [...linked, ...cssNames.filter((name) => !linked.includes(name)).sort()]) {
    used.add(name)
    sheets.push(inlineCss(decodeText(await read(name), name).trim(), directoryOf(name)))
  }
  for (const block of blocks) sheets.push(inlineCss(block, ''))

  const html = bodyOf(document).replace(
    sourceAttribute,
    (match, prefix: string, double?: string, single?: string, bare?: string) => {
      const value = double ?? single ?? bare ?? ''
      if (/^\s*data:/i.test(value)) return match
      const candidates = value.split(',').map((candidate) => {
        const [url = '', ...descriptor] = candidate.trim().split(/\s+/)
        const name = lookup('', url)
        return name ? [dataUris.get(name), ...descriptor].join(' ') : candidate.trim()
      })
      return `${prefix}"${candidates.join(', ')}"`
    },
  )

  if (missing.size > 0) throw new BundleError('missing_file', [...missing])
  const css = sheets.filter(Boolean).join('\n\n')
  const names = [...files.keys()]
  return {
    source: { html, css },
    files: {
      used: names.filter((name) => used.has(name)),
      ignored: [...names.filter((name) => !used.has(name)), ...skipped],
    },
  }
}
