import { maxCssLength, maxHtmlLength, type PageSource } from './types.js'
import { type Inflate, readZip, type ZipEntry, ZipError } from './zip.js'

const maxBytesPerCharacter = 4

export const bundleLimits = {
  zipBytes: 400_000,
  htmlCharacters: maxHtmlLength,
  cssCharacters: maxCssLength,
} as const

export const bundleErrorCodes = [
  'too_large',
  'not_zip',
  'encrypted',
  'unsupported',
  'unsafe_path',
  'duplicate',
  'missing_index',
  'file_too_large',
  'encoding',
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

const pageFiles = { html: 'index.html', css: 'styles.css' } as const

function systemFile(name: string): boolean {
  const parts = name.split('/')
  if (parts[0] === '__MACOSX') return true
  if (parts.some((part) => part.startsWith('.'))) return true
  return ['thumbs.db', 'desktop.ini'].includes((parts.at(-1) ?? '').toLowerCase())
}

function wrapperOf(names: string[]): string {
  const first = names[0]?.split('/')[0]
  const wrapped =
    first !== undefined &&
    !names.some((name) => name.toLowerCase() === pageFiles.html) &&
    names.every((name) => name.startsWith(`${first}/`))
  return wrapped ? `${first}/` : ''
}

function rootFiles(entries: ZipEntry[]): Map<string, ZipEntry> {
  const prefix = wrapperOf(entries.map((entry) => entry.name))
  const files = new Map<string, ZipEntry>()
  for (const entry of entries) {
    const name = entry.name.slice(prefix.length)
    if (files.has(name)) throw new BundleError('duplicate', [name])
    files.set(name, entry)
  }
  return files
}

function findFile(files: Map<string, ZipEntry>, wanted: string): [string, ZipEntry] | null {
  for (const [name, entry] of files) if (name.toLowerCase() === wanted) return [name, entry]
  return null
}

function decodeText(data: Uint8Array, name: string): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(data).replace(/^﻿/, '')
  } catch {
    throw new BundleError('encoding', [name])
  }
}

function bodyOf(document: string): string {
  const body = document.match(/<body\b[^>]*>([\s\S]*?)(?:<\/body\s*>|$)/i)
  if (body) return (body[1] ?? '').trim()
  return document
    .replace(/<!doctype[^>]*>/gi, '')
    .replace(/<head\b[^>]*>[\s\S]*?<\/head\s*>/gi, '')
    .replace(/<\/?html\b[^>]*>/gi, '')
    .trim()
}

async function readText(name: string, entry: ZipEntry, maxCharacters: number): Promise<string> {
  if (entry.size > maxCharacters * maxBytesPerCharacter) throw new BundleError('file_too_large', [name])
  let data: Uint8Array
  try {
    data = await entry.read()
  } catch (error) {
    if (error instanceof ZipError) throw new BundleError(error.code, [name])
    throw error
  }
  return decodeText(data, name)
}

export async function readPageBundle(bytes: Uint8Array, inflate: Inflate): Promise<PageBundle> {
  if (bytes.byteLength > bundleLimits.zipBytes) throw new BundleError('too_large')
  let entries: ZipEntry[]
  try {
    entries = readZip(bytes, inflate).filter((entry) => !entry.directory)
  } catch (error) {
    if (error instanceof ZipError) throw new BundleError(error.code, error.files)
    throw error
  }
  const skipped = entries.filter((entry) => systemFile(entry.name)).map((entry) => entry.name)
  const files = rootFiles(entries.filter((entry) => !systemFile(entry.name)))

  const index = findFile(files, pageFiles.html)
  if (!index) throw new BundleError('missing_index')
  const styles = findFile(files, pageFiles.css)

  const html = bodyOf(await readText(index[0], index[1], bundleLimits.htmlCharacters))
  const css = styles ? (await readText(styles[0], styles[1], bundleLimits.cssCharacters)).trim() : ''
  const oversized = [
    ...(html.length > bundleLimits.htmlCharacters ? [index[0]] : []),
    ...(styles && css.length > bundleLimits.cssCharacters ? [styles[0]] : []),
  ]
  if (oversized.length > 0) throw new BundleError('file_too_large', oversized)

  const used = [index[0], ...(styles ? [styles[0]] : [])]
  return {
    source: { html, css },
    files: {
      used,
      ignored: [...[...files.keys()].filter((name) => !used.includes(name)), ...skipped],
    },
  }
}
