const namedEntities: Record<string, string> = {
  nbsp: ' ',
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  ndash: '–',
  mdash: '—',
  hellip: '…',
  bull: '•',
  middot: '·',
  ldquo: '“',
  rdquo: '”',
  lsquo: '‘',
  rsquo: '’',
  ordf: 'ª',
  ordm: 'º',
  deg: '°',
}

const accents: Record<string, string> = {
  acute: '\u0301',
  grave: '\u0300',
  circ: '\u0302',
  tilde: '\u0303',
  uml: '\u0308',
  cedil: '\u0327',
}

function decodeEntity(whole: string, code: string): string {
  if (code.startsWith('#')) {
    const point = /^#x/i.test(code) ? Number.parseInt(code.slice(2), 16) : Number(code.slice(1))
    return Number.isInteger(point) && point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : ''
  }
  const named = namedEntities[code.toLowerCase()]
  if (named) return named
  const accented = code.match(/^([a-z])(acute|grave|circ|tilde|uml|cedil)$/i)
  if (!accented) return whole
  return `${accented[1]}${accents[(accented[2] as string).toLowerCase()]}`.normalize('NFC')
}

export function htmlToText(html: string | null | undefined): string | null {
  if (!html) return null
  const text = html
    .replace(/<li\b[^>]*>/gi, '\n• ')
    .replace(/<br\b[^>]*>|<\/(?:p|div|h[1-6]|ul|ol|li)>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, decodeEntity)
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  return text || null
}

export const REDACTED = '[removido]'

const personalPatterns = [
  /[^\s@<>()]+@[^\s@<>()]+\.[a-z]{2,}/gi,
  /\b(?:data de nascimento|nascimento|nascid[oa])\D{0,20}\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}/gi,
  /\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g,
  /(?:\+?55[\s.-]?)?(?:\(\d{2}\)|\b\d{2})[\s.-]?9?\d{4}[\s.-]?\d{4}\b/g,
  /\b\d{5}-\d{3}\b/g,
]

export function withoutPersonalNumbers(text: string): string {
  return personalPatterns.reduce((current, pattern) => current.replace(pattern, REDACTED), text)
}

export function foldText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
}
