import { describe, expect, it } from 'vitest'
import {
  errorsOf,
  formOf,
  itemRow,
  pastedLines,
  pasteInto,
  removeRow,
  sameText,
  splitRow,
  textLimits,
  textOf,
} from './opening-text.js'

const text = {
  title: 'SDR Júnior',
  summary: 'Você conversa com escolas.\n\nE marca reuniões.',
  responsibilities: ['Ligar', 'Escrever'],
  requirements: ['Ouvir'],
}
const values = (rows: readonly { value: string }[]) => rows.map((row) => row.value)

describe('opening text form', () => {
  it('goes to the form and back, dropping empty items and outer spaces', () => {
    const form = formOf({ ...text, title: ' SDR Júnior ' })
    form.requirements.push(itemRow('  '))
    expect(textOf(form)).toEqual(text)
  })

  it('counts only a real change as a change', () => {
    expect(sameText(text, { ...text, summary: `${text.summary} ` })).toBe(true)
    expect(sameText(text, { ...text, responsibilities: ['Escrever', 'Ligar'] })).toBe(false)
  })

  it('names each field that is empty or too long', () => {
    expect(errorsOf(text)).toEqual({})
    expect(errorsOf({ title: '', summary: '', responsibilities: [], requirements: [] })).toEqual({
      title: 'empty',
      summary: 'empty',
      responsibilities: 'empty',
      requirements: 'empty',
    })
    expect(
      errorsOf({
        title: 'a'.repeat(textLimits.title + 1),
        summary: 'a'.repeat(textLimits.summary + 1),
        responsibilities: ['a'.repeat(textLimits.item + 1)],
        requirements: Array.from({ length: textLimits.items + 1 }, () => 'Ouvir'),
      }),
    ).toEqual({ title: 'long', summary: 'long', responsibilities: 'long', requirements: 'long' })
  })
})

describe('opening text items', () => {
  it('splits an item at the caret and moves to the new one', () => {
    const rows = [itemRow('Ligar e escrever'), itemRow('Ouvir')]
    const change = splitRow(rows, 0, 5)
    expect(values(change.rows)).toEqual(['Ligar', 'e escrever', 'Ouvir'])
    expect(change.rows[0]?.key).toBe(rows[0]?.key)
    expect(change.focus).toEqual({ key: change.rows[1]?.key, caret: 0 })
  })

  it('removes an item and goes to the end of the one before', () => {
    const rows = [itemRow('Ligar'), itemRow(''), itemRow('Ouvir')]
    const change = removeRow(rows, 1)
    expect(values(change.rows)).toEqual(['Ligar', 'Ouvir'])
    expect(change.focus).toEqual({ key: rows[0]?.key, caret: 5 })
    expect(removeRow([itemRow('Ligar')], 0)).toEqual({ rows: [], focus: null })
  })

  it('turns a pasted list into one item per line, without the bullets', () => {
    expect(pastedLines('• Ligar\r\n- Escrever\n\n3) Ouvir\n 24 horas por semana')).toEqual([
      'Ligar',
      'Escrever',
      'Ouvir',
      '24 horas por semana',
    ])
  })

  it('pastes over the selection and keeps what comes after it', () => {
    const rows = [itemRow('Ligar hoje sempre'), itemRow('Ouvir')]
    const change = pasteInto(rows, 0, 6, 10, ['cedo', 'Escrever'])
    expect(values(change.rows)).toEqual(['Ligar cedo', 'Escrever sempre', 'Ouvir'])
    expect(change.focus).toEqual({ key: change.rows[1]?.key, caret: 8 })
  })
})
