import type { Reading } from './model.js'

const ending = /(?<=[.!?…)])(?:\s|<[^<>]*>|`+(?:json)?|[{}[\]|»"'”])+$/

const closers: [string, string][] = [
  ['»', '«'],
  ['”', '“'],
]

function keepsQuote(text: string, tail: string): boolean {
  if (tail === '"') return (text.split('"').length - 1) % 2 === 0
  return closers.some(([close, open]) => tail === close && text.includes(open))
}

export function tidyText(text: string): string {
  const tail = ending.exec(text)?.[0].trim()
  if (tail && keepsQuote(text, tail)) return text.trim()
  return text.replace(ending, '').trim()
}

export function tidyReading(reading: Reading): Reading {
  const optional = (text: string | null) => (text === null ? null : tidyText(text))
  return {
    ...reading,
    summary: tidyText(reading.summary),
    riskReason: optional(reading.riskReason),
    suggestion: optional(reading.suggestion),
    rows: reading.rows.map((row) => ({
      ...row,
      atHiring: optional(row.atHiring),
      today: tidyText(row.today),
    })),
  }
}
