import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { DurationInput, durationText, parseDuration, stepDuration } from './duration-input.js'

describe('duration input', () => {
  it('reads hours written as a number, a decimal, a clock or with the unit', () => {
    expect(parseDuration('8')).toBe(480)
    expect(parseDuration('7,5')).toBe(450)
    expect(parseDuration('7.5')).toBe(450)
    expect(parseDuration('7:30')).toBe(450)
    expect(parseDuration('7 h 30')).toBe(450)
    expect(parseDuration('8 h')).toBe(480)
    expect(parseDuration('8h')).toBe(480)
    expect(parseDuration('45 min')).toBe(45)
  })

  it('reads an empty day as zero and refuses what is not a duration of a day', () => {
    expect(parseDuration('')).toBe(0)
    expect(parseDuration('  ')).toBe(0)
    expect(parseDuration('25')).toBeNull()
    expect(parseDuration('7:75')).toBeNull()
    expect(parseDuration('oito')).toBeNull()
  })

  it('writes the duration in hours and minutes and leaves zero empty', () => {
    expect(durationText(480)).toBe('8 h')
    expect(durationText(450)).toBe('7 h 30')
    expect(durationText(425)).toBe('7 h 05')
    expect(durationText(45)).toBe('45 min')
    expect(durationText(0)).toBe('')
    expect(parseDuration(durationText(425))).toBe(425)
  })

  it('steps with the arrows inside one day', () => {
    expect(stepDuration(480, 30)).toBe(510)
    expect(stepDuration(0, -30)).toBe(0)
    expect(stepDuration(null, 30)).toBe(30)
    expect(stepDuration(1430, 30)).toBe(1440)
  })

  it('is a text field with a label, the empty text as placeholder and the error tied to it', () => {
    const html = renderToStaticMarkup(
      <DurationInput
        label="Seg"
        value="8 h"
        emptyText="Folga"
        onChange={() => undefined}
        error="Duração inválida"
      />,
    )
    expect(html).toContain('type="text"')
    expect(html).toContain('inputMode="decimal"')
    expect(html).toContain('value="8 h"')
    expect(html).toContain('placeholder="Folga"')
    expect(html).toContain('>Seg</label>')
    expect(html).toContain('aria-invalid="true"')
    const describedBy = html.match(/aria-describedby="([^"]+)"/)?.[1]
    expect(html).toContain(`id="${describedBy}" class="e-field-error"`)
    expect(
      renderToStaticMarkup(
        <DurationInput label="Sáb" value="oito" emptyText="Folga" invalid onChange={() => undefined} />,
      ),
    ).toContain('aria-invalid="true"')
  })
})
