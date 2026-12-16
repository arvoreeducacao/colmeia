import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { CalendarMonth } from './calendar.js'
import { Checkbox, lookClass } from './checkbox.js'
import { DatePicker, DateRangePicker } from './date-picker.js'
import { RadioGroup, tabStop } from './radio-group.js'
import { itemKey, optionOf, Select, searchFilter, searchThreshold } from './select.js'

const teams = [
  { value: 'design', label: 'Design' },
  { value: 'data', label: 'Dados' },
  { value: 'legal', label: 'Jurídico', disabled: true },
]

const attribute = (html: string, name: string, after = '') =>
  new RegExp(`${after}[^>]*?${name}="([^"]+)"`).exec(html)?.[1]

describe('Select', () => {
  const html = renderToStaticMarkup(
    <Select
      label="Time"
      name="team"
      value="data"
      options={teams}
      hint="Quem cuida da vaga"
      error="Escolha um time"
    />,
  )

  it('is a select-only combobox tied to its label, hint and error', () => {
    const labelId = attribute(html, 'id', '<label')
    const controlId = attribute(html, 'id', 'role="combobox"')
    expect(html).toContain(`for="${controlId}"`)
    expect(attribute(html, 'aria-labelledby', 'role="combobox"')).toBe(labelId)
    const describedBy = attribute(html, 'aria-describedby', 'role="combobox"')?.split(' ') ?? []
    expect(describedBy).toHaveLength(2)
    for (const id of describedBy) expect(html).toContain(`id="${id}"`)
    expect(html).toContain('aria-invalid="true"')
    expect(html).toContain('Escolha um time')
  })

  it('shows the chosen label on a closed trigger and keeps the list out of the page until it opens', () => {
    expect(html).toMatch(/role="combobox"[^>]*data-state="closed"/)
    expect(html).toContain('<span class="e-select-value">Dados</span>')
    expect(html).not.toContain('role="option"')
  })

  it('keys each option apart from its label, so an empty value can stand for every option', () => {
    expect(itemKey('')).toBe('v:')
    expect(itemKey(3)).toBe('v:3')
    expect(optionOf(teams, 'v:data')?.label).toBe('Dados')
    expect(optionOf([{ value: '', label: 'Todos' }], itemKey(''))?.label).toBe('Todos')
    expect(optionOf(teams, 'v:missing')).toBeUndefined()
  })

  it('sends the value with the form under its name', () => {
    expect(html).toMatch(
      /<input type="text" class="e-form-value" tabindex="-1" aria-hidden="true"[^>]*name="team" value="data"/,
    )
  })

  it('shows the placeholder when nothing is chosen and blocks an empty required submit', () => {
    const empty = renderToStaticMarkup(
      <Select aria-label="Time" required options={teams} placeholder="Todos" />,
    )
    expect(empty).toContain('<span class="e-select-value is-placeholder">Todos</span>')
    expect(empty).toContain('aria-label="Time"')
    expect(empty).toContain('aria-required="true"')
    expect(empty).toMatch(/class="e-form-value"[^>]*required=""[^>]*value=""/)
  })

  it('can be read and changed without a controlled value', () => {
    const uncontrolled = renderToStaticMarkup(
      <Select aria-label="Time" defaultValue="design" options={teams} />,
    )
    expect(uncontrolled).toContain('<span class="e-select-value">Design</span>')
  })

  it('locks the trigger when disabled', () => {
    expect(renderToStaticMarkup(<Select aria-label="Time" disabled options={teams} />)).toMatch(
      /role="combobox"[^>]*disabled=""/,
    )
  })

  it('opens a searchable list when the list is long', () => {
    const many = Array.from({ length: searchThreshold + 1 }, (_, index) => ({
      value: `team-${index}`,
      label: `Time ${index}`,
    }))
    const searchable = renderToStaticMarkup(<Select label="Time" value="team-3" options={many} />)
    expect(searchable).toMatch(/aria-haspopup="listbox"[^>]*role="combobox"/)
    expect(searchable).toContain('data-searchable=""')
    expect(searchable).toContain('<span class="e-select-value">Time 3</span>')
    expect(renderToStaticMarkup(<Select label="Time" options={teams} searchable />)).toContain(
      'data-searchable',
    )
    expect(renderToStaticMarkup(<Select label="Time" options={many} searchable={false} />)).not.toContain(
      'data-searchable',
    )
  })

  it('finds options by label without accents or case', () => {
    expect(searchFilter('v:legal', 'juri', ['Jurídico'])).toBe(1)
    expect(searchFilter('v:data', 'design', ['Dados'])).toBe(0)
  })
})

describe('DatePicker', () => {
  const html = renderToStaticMarkup(
    <DatePicker label="Início" name="start" value="2026-12-15" min="2026-12-01" error="Confira a data" />,
  )

  it('is a text field in dd/mm/aaaa with the format read to screen readers', () => {
    const inputId = attribute(html, 'id', '<input')
    expect(html).toContain(`for="${inputId}"`)
    expect(html).toContain('inputMode="numeric"')
    expect(html).toContain('placeholder="dd/mm/aaaa"')
    expect(html).toContain('value="15/12/2026"')
    const describedBy = attribute(html, 'aria-describedby', 'class="e-date-input"')?.split(' ') ?? []
    expect(describedBy.length).toBeGreaterThanOrEqual(2)
    expect(html).toContain('Digite no formato dd/mm/aaaa ou escolha no calendário.')
    expect(html).toContain('aria-invalid="true"')
  })

  it('opens the calendar from a button that says the chosen day', () => {
    expect(html).toContain(
      'aria-label="Abrir calendário, terça-feira, 15 de dezembro de 2026 escolhido" aria-haspopup="dialog" aria-expanded="false"',
    )
  })

  it('submits the ISO date under its name, never the typed text', () => {
    expect(html).toMatch(/class="e-form-value"[^>]*name="start" value="2026-12-15"/)
    expect(html).not.toMatch(/class="e-date-input"[^>]*name=/)
  })

  it('submits an empty value and keeps the native required check on the text field', () => {
    const empty = renderToStaticMarkup(<DatePicker label="Início" name="start" required />)
    expect(empty).toMatch(/class="e-date-input"[^>]*required=""/)
    expect(empty).toMatch(/class="e-form-value"[^>]*name="start" value=""/)
    expect(empty).toContain('aria-label="Abrir calendário"')
  })

  it('writes the date out with the weekday when asked, and keeps the ISO value', () => {
    const long = renderToStaticMarkup(
      <DatePicker label="Abre em" name="opens" value="2026-12-17" display="long" />,
    )
    expect(long).toContain('value="qui., 17 de dezembro"')
    expect(long).toMatch(/class="e-form-value"[^>]*name="opens" value="2026-12-17"/)
  })
})

describe('DateRangePicker', () => {
  const html = renderToStaticMarkup(
    <DateRangePicker
      label="Período"
      startName="startDate"
      endName="endDate"
      required
      requireEnd={false}
      value={{ start: '2027-01-10', end: '2027-01-24' }}
    />,
  )

  it('groups the start and end fields under one legend', () => {
    expect(html).toContain('<fieldset class="e-field e-range"><legend class="e-label">Período</legend>')
    expect(html).toContain('>Início</label>')
    expect(html).toContain('>Fim</label>')
    expect(html).toContain('value="10/01/2027"')
    expect(html).toContain('value="24/01/2027"')
  })

  it('names each calendar button for its own end of the period', () => {
    expect(html).toContain(
      'aria-label="Abrir calendário do início, domingo, 10 de janeiro de 2027 escolhido"',
    )
    expect(html).toContain('aria-label="Abrir calendário do fim, domingo, 24 de janeiro de 2027 escolhido"')
  })

  it('requires the start, leaves the end optional and submits both dates', () => {
    expect(html.match(/class="e-date-input"[^>]*required=""/g)).toHaveLength(1)
    expect(html).toMatch(/name="startDate" value="2027-01-10"/)
    expect(html).toMatch(/name="endDate" value="2027-01-24"/)
  })
})

describe('CalendarMonth', () => {
  const grid = (props: Partial<Parameters<typeof CalendarMonth>[0]> = {}) =>
    renderToStaticMarkup(
      <CalendarMonth
        labelledBy="month"
        focused="2026-12-15"
        marks={{ start: '2026-12-15', end: '2026-12-15' }}
        today="2026-12-10"
        bounds={{ min: '2026-12-05' }}
        {...props}
      />,
    )

  it('is a grid with weekday headers from Sunday, named by the month title', () => {
    const html = grid()
    expect(html).toContain('<table role="grid" class="e-cal-grid" aria-labelledby="month">')
    const headers = [...html.matchAll(/abbr="([^"]+)"/g)].map((match) => match[1])
    expect(headers).toEqual([
      'domingo',
      'segunda-feira',
      'terça-feira',
      'quarta-feira',
      'quinta-feira',
      'sexta-feira',
      'sábado',
    ])
    expect(html.match(/<tr>/g)).toHaveLength(6)
    expect(html.match(/class="e-cal-empty"/g)).toHaveLength(4)
  })

  it('lets only the focused day take Tab and marks today, the chosen day and days out of range', () => {
    const html = grid()
    expect(html.match(/tabindex="0"/g)).toHaveLength(1)
    expect(html).toMatch(/data-date="2026-12-15" tabindex="0" aria-selected="true"/)
    expect(html).toMatch(/data-date="2026-12-10" tabindex="-1" aria-selected="false" aria-current="date"/)
    expect(html).toContain('aria-label="quinta-feira, 10 de dezembro de 2026, hoje"')
    expect(html).toMatch(/data-date="2026-12-04" tabindex="-1" aria-selected="false" aria-disabled="true"/)
  })

  it('selects every day of a period and names its start and end', () => {
    const html = grid({ range: true, marks: { start: '2026-12-14', end: '2026-12-18' } })
    expect(html.match(/aria-selected="true"/g)).toHaveLength(5)
    expect(html).toContain('aria-label="segunda-feira, 14 de dezembro de 2026, início"')
    expect(html).toContain('aria-label="sexta-feira, 18 de dezembro de 2026, fim"')
    expect(html).toContain('class="e-cal-day is-start in-range"')
    expect(html).toContain('class="e-cal-day is-end in-range"')
  })

  it('previews the period up to the day under focus while the end is open', () => {
    const html = grid({ range: true, marks: { start: '2026-12-14', end: null, preview: '2026-12-16' } })
    expect(html.match(/in-preview/g)).toHaveLength(3)
  })
})

describe('Checkbox', () => {
  it('follows the checkbox pattern with true, false and mixed', () => {
    expect(renderToStaticMarkup(<Checkbox checked>Google</Checkbox>)).toContain(
      'role="checkbox" aria-checked="true" class="e-toggle e-check is-on"',
    )
    expect(renderToStaticMarkup(<Checkbox checked={false}>Google</Checkbox>)).toContain(
      'role="checkbox" aria-checked="false" class="e-toggle e-check"',
    )
    expect(renderToStaticMarkup(<Checkbox indeterminate>Todos</Checkbox>)).toContain('aria-checked="mixed"')
  })

  it('uses its text as the name and keeps the box out of the screen reader', () => {
    const html = renderToStaticMarkup(<Checkbox defaultChecked>Google Workspace</Checkbox>)
    expect(html).toContain('<span class="e-check-box" aria-hidden="true">')
    expect(html).toMatch(/<\/span>Google Workspace<\/button>/)
  })

  it('sends name and value only while checked, like a native checkbox', () => {
    expect(renderToStaticMarkup(<Checkbox name="systems" value="google" checked />)).toMatch(
      /name="systems" value="google"/,
    )
    expect(renderToStaticMarkup(<Checkbox name="systems" value="google" checked={false} />)).not.toContain(
      'name="systems"',
    )
    expect(renderToStaticMarkup(<Checkbox name="systems" indeterminate />)).not.toContain('name="systems"')
  })

  it('passes the accessible name and disabled state through', () => {
    const html = renderToStaticMarkup(
      <Checkbox look="pill" aria-label="Segunda" checked disabled>
        S
      </Checkbox>,
    )
    expect(html).toContain('aria-label="Segunda"')
    expect(html).toContain('disabled=""')
    expect(html).toContain('class="e-toggle e-pill is-on"')
    expect(html).not.toContain('e-check-box')
  })

  it('builds the look classes', () => {
    expect(lookClass('e-check', 'default', true, 'row')).toBe('e-toggle e-check is-on row')
    expect(lookClass('e-check', 'plain', false, 'card')).toBe('e-toggle card')
  })
})

describe('RadioGroup', () => {
  const kinds = [
    { value: 'vacation', label: 'Férias' },
    { value: 'day_off', label: 'Folga' },
    { value: 'leave', label: 'Licença', disabled: true },
  ]

  it('is a radio group named by its label, with one radio per option', () => {
    const html = renderToStaticMarkup(<RadioGroup label="Tipo" name="kind" value="day_off" options={kinds} />)
    const labelId = attribute(html, 'aria-labelledby', 'role="radiogroup"')
    expect(html).toContain(`<span id="${labelId}" class="e-radios-label">Tipo</span>`)
    expect(html.match(/role="radio"/g)).toHaveLength(3)
    expect(html).toMatch(/aria-checked="true" data-value="day_off" tabindex="0"/)
    expect(html).toMatch(/aria-checked="false" data-value="vacation" tabindex="-1"/)
    expect(html).toMatch(/data-value="leave" tabindex="-1" disabled=""/)
    expect(html).toMatch(/name="kind" value="day_off"/)
  })

  it('puts the Tab stop on the checked radio, or the first one that can be chosen', () => {
    expect(tabStop(kinds, 1)).toBe(1)
    expect(tabStop(kinds, -1)).toBe(0)
    expect(tabStop([{ disabled: true }, {}], -1)).toBe(1)
    expect(tabStop(kinds, 2)).toBe(0)
  })

  it('hides the label, ties hint and error, and marks the whole group invalid', () => {
    const html = renderToStaticMarkup(
      <RadioGroup label="Tipo" hideLabel options={kinds} required error="Escolha um tipo" />,
    )
    expect(html).toContain('class="e-visually-hidden">Tipo</span>')
    expect(html).toContain('aria-required="true"')
    expect(html).toContain('aria-invalid="true"')
    const describedBy = attribute(html, 'aria-describedby', 'role="radiogroup"')
    expect(html).toContain(`id="${describedBy}" class="e-field-error"`)
    expect(html).toMatch(/class="e-form-value"[^>]*required=""[^>]*value=""/)
  })

  it('renders pills without the round mark', () => {
    const html = renderToStaticMarkup(
      <RadioGroup label="Público" look="pill" defaultValue="vacation" options={kinds} />,
    )
    expect(html).toContain('class="e-toggle e-pill is-on">Férias</button>')
    expect(html).not.toContain('e-radio-mark')
  })
})
