import { CaretLeft, CaretRight } from '@phosphor-icons/react'
import { type KeyboardEvent, type RefObject, useId, useLayoutEffect, useRef, useState } from 'react'
import {
  addMonths,
  type Bounds,
  clampDate,
  type DateRange,
  dayLabel,
  endOfMonth,
  gridKey,
  inRange,
  monthTitle,
  monthWeeks,
  outOfBounds,
  parseIso,
  startOfMonth,
} from './date.js'
import { messages } from './messages.js'
import { placementStyle, useAnchoredPopup, useOutsidePointer } from './popup.js'

const t = messages.date

export type CalendarMarks = DateRange & { preview?: string | null }

function cellClass(day: string, marks: CalendarMarks, today: string, disabled: boolean): string {
  const preview =
    marks.preview && marks.start && !marks.end && marks.preview >= marks.start
      ? { start: marks.start, end: marks.preview }
      : null
  return [
    'e-cal-day',
    day === today ? 'is-today' : '',
    disabled ? 'is-disabled' : '',
    day === marks.start ? 'is-start' : '',
    day === marks.end ? 'is-end' : '',
    inRange(day, marks) ? 'in-range' : '',
    preview && inRange(day, preview) ? 'in-preview' : '',
  ]
    .filter(Boolean)
    .join(' ')
}

function cellLabel(day: string, marks: CalendarMarks, today: string, range: boolean): string {
  const extra = [
    day === today ? t.today : '',
    range && day === marks.start ? messages.range.startMark : '',
    range && day === marks.end ? messages.range.endMark : '',
  ].filter(Boolean)
  return [dayLabel(day), ...extra].join(', ')
}

const dayOf = (target: EventTarget) =>
  target instanceof Element ? (target.closest('[data-date]')?.getAttribute('data-date') ?? null) : null

export function CalendarMonth({
  labelledBy,
  focused,
  marks,
  today,
  bounds,
  range = false,
  onPick,
  onFocusDay,
  onKeyDown,
}: {
  labelledBy: string
  focused: string
  marks: CalendarMarks
  today: string
  bounds: Bounds
  range?: boolean
  onPick?: (day: string) => void
  onFocusDay?: (day: string) => void
  onKeyDown?: (event: KeyboardEvent<HTMLTableElement>) => void
}) {
  const parts = parseIso(focused)
  if (!parts) return null
  const weeks = monthWeeks(parts.year, parts.month)
  const usable = (day: string | null): day is string => day !== null && outOfBounds(day, bounds) === null
  return (
    <table
      // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: the WAI-ARIA date picker dialog pattern is a table with the grid role
      role="grid"
      className="e-cal-grid"
      aria-labelledby={labelledBy}
      onKeyDown={onKeyDown}
      onClick={(event) => {
        const day = dayOf(event.target)
        if (usable(day)) onPick?.(day)
      }}
      onFocus={(event) => {
        const day = dayOf(event.target)
        if (day) onFocusDay?.(day)
      }}
      onMouseOver={(event) => {
        const day = dayOf(event.target)
        if (usable(day)) onFocusDay?.(day)
      }}
    >
      <thead>
        <tr>
          {t.weekdaysShort.map((short, index) => (
            <th key={t.weekdays[index]} scope="col" abbr={t.weekdays[index]} className="e-cal-weekday">
              <span aria-hidden="true">{short}</span>
              <span className="e-visually-hidden">{t.weekdays[index]}</span>
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {weeks.map((week) => (
          <tr key={week[0]?.key}>
            {week.map(({ key, day }) => {
              if (!day) return <td key={key} className="e-cal-empty" />
              const disabled = outOfBounds(day, bounds) !== null
              const selected = range ? inRange(day, marks) || day === marks.start : day === marks.start
              return (
                // biome-ignore lint/a11y/useAriaPropsSupportedByRole: a cell of a grid table is a gridcell, which takes aria-selected
                <td
                  key={key}
                  data-date={day}
                  tabIndex={day === focused ? 0 : -1}
                  aria-selected={selected}
                  aria-disabled={disabled ? true : undefined}
                  aria-current={day === today ? 'date' : undefined}
                  aria-label={cellLabel(day, marks, today, range)}
                  className={cellClass(day, marks, today, disabled)}
                >
                  <span aria-hidden="true">{Number(day.slice(8))}</span>
                </td>
              )
            })}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

export type CalendarDialogProps = {
  label: string
  anchor: RefObject<HTMLElement | null>
  inside: readonly RefObject<HTMLElement | null>[]
  marks: DateRange
  initial: string
  today: string
  bounds: Bounds
  range?: boolean
  status?: string
  onPick: (day: string) => void
  onClose: (returnFocus: boolean) => void
}

const dialogSize = { width: 296, preferredHeight: 360 }

export function CalendarDialog({
  label,
  anchor,
  inside,
  marks,
  initial,
  today,
  bounds,
  range = false,
  status,
  onPick,
  onClose,
}: CalendarDialogProps) {
  const headingId = useId()
  const keysId = useId()
  const [focused, setFocused] = useState(() => clampDate(initial, bounds))
  const [preview, setPreview] = useState<string | null>(null)
  const dialog = useRef<HTMLDivElement>(null)
  const grid = useRef<HTMLDivElement>(null)
  const moveFocus = useRef(true)
  const placement = useAnchoredPopup(true, anchor, dialogSize)

  useOutsidePointer(true, [dialog, ...inside], () => onClose(false))

  const placed = placement !== null

  useLayoutEffect(() => {
    if (!placed || !moveFocus.current) return
    moveFocus.current = false
    grid.current?.querySelector<HTMLElement>(`[data-date="${focused}"]`)?.focus()
  }, [focused, placed])

  const goTo = (day: string, focus: boolean) => {
    moveFocus.current = focus
    setFocused(clampDate(day, bounds))
  }

  const pick = (day: string) => {
    if (outOfBounds(day, bounds)) return
    setPreview(null)
    moveFocus.current = true
    setFocused(day)
    onPick(day)
  }

  const onGridKey = (event: KeyboardEvent<HTMLTableElement>) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      pick(focused)
      return
    }
    const next = gridKey(event.key, focused, event.shiftKey)
    if (!next) return
    event.preventDefault()
    goTo(next, true)
    if (range) setPreview(clampDate(next, bounds))
  }

  const onDialogKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      onClose(true)
      return
    }
    if (event.key !== 'Tab' || !dialog.current) return
    const stops = [...dialog.current.querySelectorAll<HTMLElement>('button:not([disabled]), [tabindex="0"]')]
    const first = stops[0]
    const last = stops[stops.length - 1]
    if (!first || !last) return
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault()
      first.focus()
    }
  }

  const previous = addMonths(focused, -1)
  const next = addMonths(focused, 1)

  return (
    <div
      ref={dialog}
      role="dialog"
      aria-modal="true"
      aria-label={label}
      aria-describedby={keysId}
      className="e-pop e-cal"
      style={placementStyle(placement)}
      onKeyDown={onDialogKey}
    >
      <div className="e-cal-head">
        <button
          type="button"
          className="e-cal-nav"
          aria-label={t.previousMonth}
          disabled={Boolean(bounds.min && endOfMonth(previous) < bounds.min)}
          onClick={() => goTo(previous, false)}
        >
          <CaretLeft aria-hidden="true" />
        </button>
        <h2 id={headingId} className="e-cal-title" aria-live="polite">
          {monthTitle(focused)}
        </h2>
        <button
          type="button"
          className="e-cal-nav"
          aria-label={t.nextMonth}
          disabled={Boolean(bounds.max && startOfMonth(next) > bounds.max)}
          onClick={() => goTo(next, false)}
        >
          <CaretRight aria-hidden="true" />
        </button>
      </div>
      <div ref={grid}>
        <CalendarMonth
          labelledBy={headingId}
          focused={focused}
          marks={{ ...marks, preview: range ? preview : null }}
          today={today}
          bounds={bounds}
          range={range}
          onPick={pick}
          onFocusDay={(day) => {
            if (range) setPreview(day)
          }}
          onKeyDown={onGridKey}
        />
      </div>
      {status === undefined ? null : (
        <p className="e-cal-status" aria-live="polite">
          {status}
        </p>
      )}
      <p id={keysId} className="e-visually-hidden">
        {t.keys}
      </p>
    </div>
  )
}
