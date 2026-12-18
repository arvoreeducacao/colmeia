import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { maskTime, parseTime, stepTime, TimeInput } from './time-input.js'

describe('time input', () => {
  it('masks what is typed into hours and minutes', () => {
    expect(maskTime('9')).toBe('9')
    expect(maskTime('093')).toBe('09:3')
    expect(maskTime('0930')).toBe('09:30')
    expect(maskTime('09:305')).toBe('09:30')
    expect(maskTime('ab12cd')).toBe('12')
  })

  it('reads a valid time and refuses hours or minutes out of the day', () => {
    expect(parseTime('09:30')).toBe('09:30')
    expect(parseTime('930')).toBe('09:30')
    expect(parseTime('23:59')).toBe('23:59')
    expect(parseTime('24:00')).toBeNull()
    expect(parseTime('12:60')).toBeNull()
    expect(parseTime('9')).toBeNull()
  })

  it('steps with the arrows and wraps around midnight', () => {
    expect(stepTime('09:00', 5)).toBe('09:05')
    expect(stepTime('23:58', 5)).toBe('00:03')
    expect(stepTime('00:02', -5)).toBe('23:57')
    expect(stepTime(null, 5)).toBe('00:05')
  })

  it('is a text field with a label, a numeric keyboard and the error tied to it', () => {
    const html = renderToStaticMarkup(
      <TimeInput label="Entrada" value="09:00" onChange={() => undefined} error="Hora inválida" />,
    )
    expect(html).toContain('type="text"')
    expect(html).toContain('inputMode="numeric"')
    expect(html).toContain('value="09:00"')
    expect(html).toContain('>Entrada</label>')
    expect(html).toContain('aria-invalid="true"')
    const describedBy = html.match(/aria-describedby="([^"]+)"/)?.[1]
    expect(html).toContain(`id="${describedBy}" class="e-field-error"`)
  })
})
