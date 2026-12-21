import type { OpeningText } from './api/schemas.js'

export type ListName = 'responsibilities' | 'requirements'
export type ItemRow = { key: string; value: string }
export type TextForm = Record<'title' | 'summary', string> & Record<ListName, ItemRow[]>
export type TextField = 'title' | 'summary' | ListName
export type TextErrors = Partial<Record<TextField, 'empty' | 'long'>>

export const listNames: readonly ListName[] = ['responsibilities', 'requirements']
export const textLimits = { title: 120, summary: 5000, item: 600, items: 30 }

let nextKey = 0
export const itemRow = (value = ''): ItemRow => ({ key: `item-${nextKey++}`, value })

const rowsOf = (values: readonly string[]) => values.map((value) => itemRow(value))

export function formOf(text: OpeningText): TextForm {
  return {
    title: text.title,
    summary: text.summary,
    responsibilities: rowsOf(text.responsibilities),
    requirements: rowsOf(text.requirements),
  }
}

const valuesOf = (rows: readonly ItemRow[]) => rows.map((row) => row.value.trim()).filter(Boolean)

export function textOf(form: TextForm): OpeningText {
  return {
    title: form.title.trim(),
    summary: form.summary.trim(),
    responsibilities: valuesOf(form.responsibilities),
    requirements: valuesOf(form.requirements),
  }
}

export function sameText(a: OpeningText, b: OpeningText): boolean {
  return JSON.stringify(textOf(formOf(a))) === JSON.stringify(textOf(formOf(b)))
}

export function errorsOf(text: OpeningText): TextErrors {
  const errors: TextErrors = {}
  for (const field of ['title', 'summary'] as const) {
    if (!text[field]) errors[field] = 'empty'
    else if (text[field].length > textLimits[field]) errors[field] = 'long'
  }
  for (const list of listNames) {
    const items = text[list]
    if (items.length === 0) errors[list] = 'empty'
    else if (items.length > textLimits.items || items.some((item) => item.length > textLimits.item))
      errors[list] = 'long'
  }
  return errors
}

export type RowsChange = { rows: ItemRow[]; focus: { key: string; caret: number } | null }

export function splitRow(rows: readonly ItemRow[], index: number, start: number, end = start): RowsChange {
  const row = rows[index]
  if (!row) return { rows: [...rows], focus: null }
  const added = itemRow(row.value.slice(end).trimStart())
  const next = [...rows]
  next.splice(index, 1, { ...row, value: row.value.slice(0, start).trimEnd() }, added)
  return { rows: next, focus: { key: added.key, caret: 0 } }
}

export function removeRow(rows: readonly ItemRow[], index: number): RowsChange {
  const next = rows.filter((_, at) => at !== index)
  const neighbor = next[index - 1] ?? next[0]
  return { rows: next, focus: neighbor ? { key: neighbor.key, caret: neighbor.value.length } : null }
}

const bullet = /^\s*(?:[-*•·–—]|\d{1,2}[.)])\s+/u

export function pastedLines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.replace(bullet, '').trim())
    .filter(Boolean)
}

export function pasteInto(
  rows: readonly ItemRow[],
  index: number,
  start: number,
  end: number,
  lines: readonly string[],
): RowsChange {
  const row = rows[index]
  const [first, ...rest] = lines
  if (!row || first === undefined) return { rows: [...rows], focus: null }
  const tail = row.value.slice(end)
  const values = [row.value.slice(0, start) + first, ...rest]
  const caret = (values.at(-1) ?? '').length
  values[values.length - 1] += tail
  const pasted = values.map((value, at) => (at === 0 ? { ...row, value } : itemRow(value)))
  const next = [...rows]
  next.splice(index, 1, ...pasted)
  return { rows: next, focus: { key: pasted.at(-1)?.key ?? row.key, caret } }
}
