import { inflateRaw } from '../careers/pages/inflate.js'
import { readZip, ZipError } from '../careers/pages/zip.js'

const documentPath = 'word/document.xml'
const maxDocumentBytes = 8 * 1024 * 1024
const maxTextChars = 20000

const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }

export function documentXmlText(xml: string): string {
  return xml
    .replace(/<w:tab\/>/g, '\t')
    .replace(/<w:br\/>|<w:cr\/>/g, '\n')
    .replace(/<\/w:p>/g, '\n')
    .replace(/<[^<>]*>/g, '')
    .replace(/&(amp|lt|gt|quot|apos);/g, (_, name: string) => entities[name] ?? '')
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
    .split('\n')
    .map((line) => line.trimEnd())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, maxTextChars)
}

export function isZip(bytes: Uint8Array): boolean {
  return bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04
}

export async function docxText(bytes: Uint8Array): Promise<string | null> {
  if (!isZip(bytes)) return null
  try {
    const entry = readZip(bytes, inflateRaw).find((candidate) => candidate.name === documentPath)
    if (!entry || entry.size > maxDocumentBytes) return null
    const text = documentXmlText(new TextDecoder().decode(await entry.read()))
    return text || null
  } catch (error) {
    if (error instanceof ZipError || error instanceof RangeError) return null
    throw error
  }
}
