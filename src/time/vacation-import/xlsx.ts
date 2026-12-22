import { inflateRawSync } from 'node:zlib'
import type { Cell, RawTab } from './source.js'

const maxContentBytes = 64 * 1024 * 1024
const endOfDirectorySignature = 0x06054b50
const directorySignature = 0x02014b50
const localHeaderSignature = 0x04034b50

export class InvalidWorkbook extends Error {
  constructor(reason: string) {
    super(`invalid workbook: ${reason}`)
    this.name = 'InvalidWorkbook'
  }
}

function zipEntries(zip: Buffer): Map<string, () => Buffer> {
  let end = -1
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 22 - 65_535); i--) {
    if (zip.readUInt32LE(i) === endOfDirectorySignature) {
      end = i
      break
    }
  }
  if (end < 0) throw new InvalidWorkbook('not a zip file')
  const count = zip.readUInt16LE(end + 10)
  let offset = zip.readUInt32LE(end + 16)
  const entries = new Map<string, () => Buffer>()
  let left = maxContentBytes
  for (let n = 0; n < count; n++) {
    if (offset + 46 > zip.length || zip.readUInt32LE(offset) !== directorySignature) {
      throw new InvalidWorkbook('broken zip directory')
    }
    const method = zip.readUInt16LE(offset + 10)
    const compressedSize = zip.readUInt32LE(offset + 20)
    const nameLength = zip.readUInt16LE(offset + 28)
    const extraLength = zip.readUInt16LE(offset + 30)
    const commentLength = zip.readUInt16LE(offset + 32)
    const localOffset = zip.readUInt32LE(offset + 42)
    const name = zip.toString('utf8', offset + 46, offset + 46 + nameLength)
    entries.set(name, () => {
      if (zip.readUInt32LE(localOffset) !== localHeaderSignature)
        throw new InvalidWorkbook('broken zip entry')
      const start = localOffset + 30 + zip.readUInt16LE(localOffset + 26) + zip.readUInt16LE(localOffset + 28)
      const data = zip.subarray(start, start + compressedSize)
      if (method === 0) return data
      if (method === 8) {
        const content = inflateRawSync(data, { maxOutputLength: Math.max(1, left) })
        left -= content.length
        return content
      }
      throw new InvalidWorkbook('unsupported compression')
    })
    offset += 46 + nameLength + extraLength + commentLength
  }
  return entries
}

const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }

export function decodeXml(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, entity: string) => {
    if (entity.startsWith('#x') || entity.startsWith('#X'))
      return String.fromCodePoint(Number.parseInt(entity.slice(2), 16))
    if (entity.startsWith('#')) return String.fromCodePoint(Number.parseInt(entity.slice(1), 10))
    return entities[entity] ?? match
  })
}

const attribute = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1]

function textOf(xml: string): string {
  const withoutPhonetic = xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '')
  let text = ''
  for (const match of withoutPhonetic.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g))
    text += decodeXml(match[1] ?? '')
  return text
}

function sharedStrings(xml: string | undefined): string[] {
  if (!xml) return []
  return [...xml.matchAll(/<si>([\s\S]*?)<\/si>/g)].map((match) => textOf(match[1] ?? ''))
}

function columnIndex(reference: string): number {
  const letters = /^[A-Z]+/.exec(reference)?.[0] ?? ''
  let index = 0
  for (const letter of letters) index = index * 26 + (letter.charCodeAt(0) - 64)
  return index - 1
}

function cellValue(tag: string, body: string, strings: readonly string[]): Cell {
  const type = attribute(tag, 't')
  const raw = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1]
  if (type === 'inlineStr') return textOf(body)
  if (raw === undefined) return null
  const value = decodeXml(raw)
  if (type === 's') return strings[Number(value)] ?? null
  if (type === 'b') return value === '1'
  if (type === 'str' || type === 'd') return value
  if (type === 'e') return null
  const number = Number(value)
  return Number.isFinite(number) ? number : value
}

function sheetRows(xml: string, strings: readonly string[]): Cell[][] {
  const rows: Cell[][] = []
  for (const rowMatch of xml.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    const rowNumber = Number(attribute(rowMatch[1] ?? '', 'r') ?? rows.length + 1)
    const row: Cell[] = []
    let next = 0
    for (const cellMatch of (rowMatch[2] ?? '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const tag = cellMatch[1] ?? ''
      const reference = attribute(tag, 'r')
      const index = reference ? columnIndex(reference) : next
      row[index] = cellValue(tag, cellMatch[2] ?? '', strings)
      next = index + 1
    }
    rows[rowNumber - 1] = Array.from(row, (cell) => cell ?? null)
  }
  return Array.from(rows, (row) => row ?? [])
}

function resolveTarget(target: string): string {
  if (target.startsWith('/')) return target.slice(1)
  const parts: string[] = ['xl']
  for (const part of target.split('/')) {
    if (part === '..') parts.pop()
    else if (part !== '.') parts.push(part)
  }
  return parts.join('/')
}

export function readXlsx(file: Buffer): RawTab[] {
  const entries = zipEntries(file)
  const read = (name: string) => entries.get(name)?.().toString('utf8')
  const workbook = read('xl/workbook.xml')
  const relations = read('xl/_rels/workbook.xml.rels')
  if (!workbook || !relations) throw new InvalidWorkbook('missing workbook')
  const targets = new Map<string, string>()
  for (const match of relations.matchAll(/<Relationship\b[^>]*>/g)) {
    const id = attribute(match[0], 'Id')
    const target = attribute(match[0], 'Target')
    if (id && target) targets.set(id, resolveTarget(decodeXml(target)))
  }
  const strings = sharedStrings(read('xl/sharedStrings.xml'))
  const tabs: RawTab[] = []
  for (const match of workbook.matchAll(/<sheet\b[^>]*>/g)) {
    const name = attribute(match[0], 'name')
    const target = targets.get(attribute(match[0], 'r:id') ?? '')
    const xml = target ? read(target) : undefined
    if (name === undefined || !xml) continue
    tabs.push({ name: decodeXml(name), rows: sheetRows(xml, strings) })
  }
  return tabs
}
