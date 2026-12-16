import { CalendarBlank, WarningCircle } from '@phosphor-icons/react'
import {
  type ChangeEvent,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react'
import { interpolate } from '../i18n/format.js'
import { CalendarDialog } from './calendar.js'
import {
  type Bounds,
  boundsError,
  clampDate,
  type DateRange,
  dayLabel,
  formatBr,
  localToday,
  outOfBounds,
  parseBr,
  pickDay,
} from './date.js'
import {
  FieldNotes,
  type FieldProps,
  FormValue,
  joinIds,
  useControllable,
  useFieldIds,
  useFormReset,
} from './field.js'
import { messages } from './messages.js'
import type { ControlSize } from './select.js'

const t = messages.date

export type DateDisplay = 'numeric' | 'long'

const longFormat = new Intl.DateTimeFormat('pt-BR', {
  weekday: 'short',
  day: 'numeric',
  month: 'long',
  timeZone: 'UTC',
})

export const formatLong = (value: string | null) =>
  value ? longFormat.format(new Date(`${value}T12:00:00Z`)) : ''

type DateFieldProps = {
  id: string
  label?: ReactNode
  hideLabel?: boolean
  labelledBy?: string
  ariaLabel?: string
  value: string | null
  bounds: Bounds
  validate?: (value: string) => string | null
  required?: boolean
  disabled?: boolean
  size?: ControlSize
  describedBy?: string
  invalid?: boolean
  expanded: boolean
  openLabel?: { empty: string; withValue: string }
  inputRef: RefObject<HTMLInputElement | null>
  buttonRef: RefObject<HTMLButtonElement | null>
  onCommit: (value: string | null) => void
  onOpen: () => void
  display?: DateDisplay
}

function DateField({
  id,
  label,
  hideLabel,
  labelledBy,
  ariaLabel,
  value,
  bounds,
  validate = (day) => boundsError(day, bounds),
  required,
  disabled,
  size = 'md',
  describedBy,
  invalid,
  expanded,
  openLabel = { empty: t.open, withValue: t.openWithValue },
  inputRef,
  buttonRef,
  onCommit,
  onOpen,
  display = 'numeric',
}: DateFieldProps) {
  const base = useId()
  const formatId = `${base}format`
  const problemId = `${base}problem`
  const [text, setText] = useState(() => formatBr(value))
  const [problem, setProblem] = useState<string | null>(null)
  const [focused, setFocused] = useState(false)
  const typed = useRef<{ value: string | null } | null>(null)

  useEffect(() => {
    const own = typed.current
    typed.current = null
    if (own && own.value === value) return
    setText(formatBr(value))
    setProblem(null)
  }, [value])

  useEffect(() => {
    inputRef.current?.setCustomValidity(problem ?? '')
  }, [problem, inputRef])

  const onChange = (event: ChangeEvent<HTMLInputElement>) => {
    const raw = event.target.value
    setText(raw)
    setProblem(null)
    const parsed = parseBr(raw)
    const next = parsed && !validate(parsed) ? parsed : null
    if (next === value) return
    typed.current = { value: next }
    onCommit(next)
  }

  const onBlur = () => {
    setFocused(false)
    if (!text.trim()) return
    const parsed = parseBr(text)
    if (!parsed) {
      setProblem(t.invalid)
      return
    }
    const failure = validate(parsed)
    if (failure) setProblem(failure)
    else setText(formatBr(parsed))
  }

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown' && event.altKey) {
      event.preventDefault()
      onOpen()
    }
  }

  return (
    <div className="e-field e-date-field">
      {label ? (
        <label htmlFor={id} className={hideLabel ? 'e-visually-hidden' : 'e-label'}>
          {label}
        </label>
      ) : null}
      <div className={`e-date e-control e-control-${size}${disabled ? ' is-disabled' : ''}`}>
        <input
          ref={inputRef}
          id={id}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          spellCheck={false}
          className="e-date-input"
          placeholder={t.placeholder}
          aria-labelledby={labelledBy}
          aria-label={ariaLabel}
          aria-describedby={joinIds(formatId, describedBy, problem ? problemId : null)}
          aria-invalid={invalid || problem ? true : undefined}
          required={required}
          disabled={disabled}
          value={display === 'long' && !focused && !problem && value ? formatLong(value) : text}
          onChange={onChange}
          onFocus={() => setFocused(true)}
          onBlur={onBlur}
          onKeyDown={onKeyDown}
        />
        <button
          ref={buttonRef}
          type="button"
          className="e-date-button"
          aria-label={value ? interpolate(openLabel.withValue, { date: dayLabel(value) }) : openLabel.empty}
          aria-haspopup="dialog"
          aria-expanded={expanded}
          disabled={disabled}
          onClick={onOpen}
        >
          <CalendarBlank aria-hidden="true" />
        </button>
      </div>
      <span id={formatId} className="e-visually-hidden">
        {t.format}
      </span>
      {problem ? (
        <span id={problemId} className="e-field-error">
          <WarningCircle weight="fill" aria-hidden="true" />
          {problem}
        </span>
      ) : null}
    </div>
  )
}

export type DatePickerProps = FieldProps & {
  value?: string | null
  defaultValue?: string | null
  onChange?: (value: string | null) => void
  min?: string
  max?: string
  name?: string
  required?: boolean
  disabled?: boolean
  size?: ControlSize
  className?: string
  today?: string
  display?: DateDisplay
}

export function DatePicker(props: DatePickerProps) {
  const { min, max, disabled, size, className } = props
  const ids = useFieldIds(props)
  const bounds = { min, max }
  const today = props.today ?? localToday()
  const [value, setValue, reset] = useControllable(props.value, props.defaultValue ?? null, props.onChange)
  const [open, setOpen] = useState(false)
  const wrap = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const button = useRef<HTMLButtonElement>(null)

  useFormReset(input, reset)

  const close = (returnFocus: boolean) => {
    setOpen(false)
    if (returnFocus) button.current?.focus()
  }

  return (
    <div ref={wrap} className={className ? `e-field e-date-picker ${className}` : 'e-field e-date-picker'}>
      <DateField
        id={ids.controlId}
        label={props.label}
        hideLabel={props.hideLabel}
        labelledBy={props['aria-labelledby']}
        ariaLabel={props['aria-label']}
        value={value}
        bounds={bounds}
        required={props.required}
        disabled={disabled}
        size={size}
        describedBy={ids.describedBy}
        invalid={Boolean(props.error)}
        expanded={open}
        inputRef={input}
        buttonRef={button}
        onCommit={setValue}
        onOpen={() => setOpen((current) => !current)}
        display={props.display}
      />
      <FormValue
        name={props.name}
        value={props.name ? (value ?? '') : null}
        disabled={disabled}
        onFocus={() => input.current?.focus()}
      />
      <FieldNotes ids={ids} hint={props.hint} error={props.error} />
      {open ? (
        <CalendarDialog
          label={t.dialog}
          anchor={wrap}
          inside={[wrap]}
          marks={{ start: value, end: value }}
          initial={value ?? clampDate(today, bounds)}
          today={today}
          bounds={bounds}
          onPick={(day) => {
            setValue(day)
            close(true)
          }}
          onClose={close}
        />
      ) : null}
    </div>
  )
}

export type DateRangePickerProps = {
  label: ReactNode
  hideLabel?: boolean
  startLabel?: ReactNode
  endLabel?: ReactNode
  value?: DateRange
  defaultValue?: DateRange
  onChange?: (range: DateRange) => void
  min?: string
  max?: string
  startName?: string
  endName?: string
  required?: boolean
  requireEnd?: boolean
  disabled?: boolean
  hint?: ReactNode
  error?: ReactNode
  size?: ControlSize
  className?: string
  today?: string
}

const emptyRange: DateRange = { start: null, end: null }

export function DateRangePicker(props: DateRangePickerProps) {
  const { min, max, disabled, size, className, required } = props
  const ids = useFieldIds({ label: props.label, hint: props.hint, error: props.error })
  const today = props.today ?? localToday()
  const bounds = { min, max }
  const [range, setRange, reset] = useControllable(
    props.value,
    props.defaultValue ?? emptyRange,
    props.onChange,
  )
  const [phase, setPhase] = useState<'start' | 'end' | null>(null)
  const [opener, setOpener] = useState<'start' | 'end'>('start')
  const wrap = useRef<HTMLFieldSetElement>(null)
  const fields = useRef<HTMLDivElement>(null)
  const startInput = useRef<HTMLInputElement>(null)
  const endInput = useRef<HTMLInputElement>(null)
  const startButton = useRef<HTMLButtonElement>(null)
  const endButton = useRef<HTMLButtonElement>(null)
  const startId = `${ids.controlId}-start`
  const endId = `${ids.controlId}-end`
  const endBounds = { min: range.start && (!min || range.start > min) ? range.start : min, max }

  useFormReset(startInput, reset)

  const open = (part: 'start' | 'end') => {
    if (phase && opener === part) {
      setPhase(null)
      return
    }
    setOpener(part)
    setPhase(part === 'end' && range.start ? 'end' : 'start')
  }

  const close = (returnFocus: boolean) => {
    setPhase(null)
    if (returnFocus) (opener === 'end' ? endButton : startButton).current?.focus()
  }

  const commitStart = (start: string | null) => {
    const end = start && range.end && start > range.end ? null : range.end
    setRange({ start, end })
  }

  const initial =
    phase === 'end'
      ? (range.end ?? range.start ?? clampDate(today, bounds))
      : (range.start ?? clampDate(today, bounds))

  return (
    <fieldset
      ref={wrap}
      aria-describedby={ids.describedBy}
      className={className ? `e-field e-range ${className}` : 'e-field e-range'}
    >
      <legend className={props.hideLabel ? 'e-visually-hidden' : 'e-label'}>{props.label}</legend>
      <div ref={fields} className="e-range-fields">
        <DateField
          id={startId}
          label={props.startLabel ?? messages.range.start}
          value={range.start}
          bounds={bounds}
          required={required}
          disabled={disabled}
          size={size}
          describedBy={ids.describedBy}
          invalid={Boolean(props.error)}
          expanded={phase !== null && opener === 'start'}
          openLabel={{ empty: messages.range.openStart, withValue: messages.range.openStartWithValue }}
          inputRef={startInput}
          buttonRef={startButton}
          onCommit={commitStart}
          onOpen={() => open('start')}
        />
        <DateField
          id={endId}
          label={props.endLabel ?? messages.range.end}
          value={range.end}
          bounds={endBounds}
          validate={(day) =>
            range.start && day < range.start ? messages.range.endBeforeStart : boundsError(day, bounds)
          }
          required={props.requireEnd ?? required}
          disabled={disabled}
          size={size}
          describedBy={ids.describedBy}
          invalid={Boolean(props.error)}
          expanded={phase !== null && opener === 'end'}
          openLabel={{ empty: messages.range.openEnd, withValue: messages.range.openEndWithValue }}
          inputRef={endInput}
          buttonRef={endButton}
          onCommit={(end) => setRange({ start: range.start, end })}
          onOpen={() => open('end')}
        />
      </div>
      <FormValue
        name={props.startName}
        value={props.startName ? (range.start ?? '') : null}
        disabled={disabled}
        onFocus={() => startInput.current?.focus()}
      />
      <FormValue
        name={props.endName}
        value={props.endName ? (range.end ?? '') : null}
        disabled={disabled}
        onFocus={() => endInput.current?.focus()}
      />
      <FieldNotes ids={ids} hint={props.hint} error={props.error} />
      {phase ? (
        <CalendarDialog
          label={messages.range.dialog}
          anchor={fields}
          inside={[wrap]}
          marks={range}
          initial={initial}
          today={today}
          bounds={bounds}
          range
          status={phase === 'start' ? messages.range.pickStart : messages.range.pickEnd}
          onPick={(day) => {
            if (outOfBounds(day, bounds)) return
            const result = pickDay(range, day, phase)
            setRange(result.range)
            if (result.done) close(true)
            else setPhase('end')
          }}
          onClose={close}
        />
      ) : null}
    </fieldset>
  )
}
