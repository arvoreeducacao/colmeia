import { CaretDown, Check } from '@phosphor-icons/react'
import {
  type ChangeEvent,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useRef,
  useState,
} from 'react'
import { plural } from '../i18n/format.js'
import {
  FieldLabel,
  FieldNotes,
  type FieldProps,
  FormValue,
  useControllable,
  useFieldIds,
  useFormReset,
} from './field.js'
import {
  comboboxKey,
  firstEnabled,
  type ListKeyResult,
  matches,
  selectKey,
  startIndex,
  typeaheadIndex,
  typeaheadTimeout,
} from './listbox.js'
import { messages } from './messages.js'
import { type Placement, placementStyle, useAnchoredPopup, useOutsidePointer } from './popup.js'

export type SelectValue = string | number

export type SelectOption<V extends SelectValue> = { value: V; label: string; disabled?: boolean }

export type ControlSize = 'sm' | 'md' | 'lg'

export type SelectProps<V extends SelectValue> = FieldProps & {
  options: readonly SelectOption<V>[]
  value?: V | null
  defaultValue?: V | null
  onChange?: (value: V) => void
  placeholder?: string
  name?: string
  disabled?: boolean
  required?: boolean
  searchable?: boolean
  size?: ControlSize
  className?: string
}

export const searchThreshold = 10

const popupSize = { minWidth: 180, preferredHeight: 300 }

export function Select<V extends SelectValue>(props: SelectProps<V>) {
  const searchable = props.searchable ?? props.options.length > searchThreshold
  return searchable ? <SearchSelect {...props} /> : <PlainSelect {...props} />
}

type Entry<V extends SelectValue> = { option: SelectOption<V>; index: number }

function useSelectValue<V extends SelectValue>(props: SelectProps<V>) {
  const { onChange } = props
  return useControllable<V | null>(props.value, props.defaultValue ?? null, (next) => {
    if (next !== null) onChange?.(next)
  })
}

function OptionList<V extends SelectValue>({
  listId,
  label,
  labelledBy,
  entries,
  active,
  value,
  open,
  placement,
  popupRef,
  footer,
  onPick,
  onHover,
}: {
  listId: string
  label: string | undefined
  labelledBy: string | undefined
  entries: readonly Entry<V>[]
  active: number
  value: V | null
  open: boolean
  placement: Placement | null
  popupRef: RefObject<HTMLDivElement | null>
  footer?: ReactNode
  onPick: (position: number) => void
  onHover: (position: number) => void
}) {
  const positionOf = (target: EventTarget) =>
    target instanceof Element
      ? Number(target.closest('[data-position]')?.getAttribute('data-position') ?? -1)
      : -1
  const usable = (position: number) => position >= 0 && !entries[position]?.option.disabled
  return (
    <div
      ref={popupRef}
      className="e-pop e-listbox-pop"
      hidden={!open}
      style={open ? placementStyle(placement) : undefined}
    >
      <div
        id={listId}
        role="listbox"
        tabIndex={-1}
        className="e-listbox"
        aria-labelledby={labelledBy}
        aria-label={label}
        onMouseDown={(event) => event.preventDefault()}
        onMouseMove={(event) => {
          const position = positionOf(event.target)
          if (usable(position) && position !== active) onHover(position)
        }}
        onClick={(event) => {
          event.preventDefault()
          const position = positionOf(event.target)
          if (usable(position)) onPick(position)
        }}
        onKeyDown={(event) => event.preventDefault()}
      >
        {entries.map(({ option, index }, position) => (
          <div
            key={String(option.value)}
            id={`${listId}-${index}`}
            role="option"
            tabIndex={-1}
            data-position={position}
            data-value={String(option.value)}
            aria-selected={position === active}
            aria-disabled={option.disabled ? true : undefined}
            className={[
              'e-option',
              position === active ? 'is-active' : '',
              option.value === value ? 'is-current' : '',
            ]
              .filter(Boolean)
              .join(' ')}
          >
            <span className="e-option-label">{option.label}</span>
            {option.value === value ? <Check className="e-option-check" aria-hidden="true" /> : null}
          </div>
        ))}
      </div>
      {footer}
    </div>
  )
}

function useActiveIntoView(open: boolean, id: string | undefined) {
  useEffect(() => {
    if (open && id) document.getElementById(id)?.scrollIntoView({ block: 'nearest' })
  }, [open, id])
}

export function useOutsideLabel(controlId: string, enabled: boolean): string | undefined {
  const [labelId, setLabelId] = useState<string>()
  useEffect(() => {
    if (!enabled) return
    const label = document.querySelector<HTMLLabelElement>(`label[for="${CSS.escape(controlId)}"]`)
    if (!label) return
    if (!label.id) label.id = `${controlId}-label`
    setLabelId(label.id)
  }, [controlId, enabled])
  return labelId
}

function sizeClass(size: ControlSize = 'md') {
  return `e-control e-control-${size}`
}

function PlainSelect<V extends SelectValue>(props: SelectProps<V>) {
  const { options, disabled, size, className, placeholder = messages.select.placeholder } = props
  const ids = useFieldIds(props)
  const outsideLabel = useOutsideLabel(ids.controlId, !ids.labelledBy && !props['aria-label'])
  const labelledBy = ids.labelledBy ?? outsideLabel
  const [value, setValue, reset] = useSelectValue(props)
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const trigger = useRef<HTMLButtonElement>(null)
  const wrap = useRef<HTMLDivElement>(null)
  const popup = useRef<HTMLDivElement>(null)
  const typed = useRef({ buffer: '', timer: 0 })
  const selected = options.findIndex((option) => option.value === value)
  const current = options[selected]
  const listId = `${ids.controlId}-list`
  const activeId = open && active >= 0 ? `${listId}-${active}` : undefined
  const placement = useAnchoredPopup(open, trigger, popupSize)

  const show = (index: number) => {
    setOpen(true)
    setActive(index)
  }
  const close = () => {
    setOpen(false)
    setActive(-1)
  }
  const commit = (index: number) => {
    const option = options[index]
    if (option && !option.disabled && option.value !== value) setValue(option.value)
    close()
  }
  const type = (char: string) => {
    const state = typed.current
    window.clearTimeout(state.timer)
    state.buffer += char
    state.timer = window.setTimeout(() => {
      state.buffer = ''
    }, typeaheadTimeout)
    const match = typeaheadIndex(options, state.buffer, open ? active : selected)
    if (match >= 0) show(match)
    else if (!open) show(startIndex(options, selected))
  }

  useFormReset(trigger, reset)
  useOutsidePointer(open, [wrap], close)
  useActiveIntoView(open, activeId)

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const result = selectKey(event, {
      open,
      active,
      selected,
      typing: typed.current.buffer !== '',
      items: options,
    })
    apply(event, result, { show, move: setActive, commit, close, type })
  }

  return (
    <div ref={wrap} className={className ? `e-field e-select ${className}` : 'e-field e-select'}>
      <FieldLabel ids={ids} label={props.label} hideLabel={props.hideLabel} />
      <div className="e-select-anchor">
        <button
          ref={trigger}
          type="button"
          id={ids.controlId}
          role="combobox"
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={listId}
          aria-activedescendant={activeId}
          aria-labelledby={labelledBy}
          aria-label={props['aria-label']}
          aria-describedby={ids.describedBy}
          aria-invalid={props.error ? true : undefined}
          aria-required={props.required ? true : undefined}
          disabled={disabled}
          className={`e-select-trigger ${sizeClass(size)}`}
          onClick={() => (open ? close() : show(startIndex(options, selected)))}
          onKeyDown={onKeyDown}
          onKeyUp={(event) => {
            if (event.key === ' ') event.preventDefault()
          }}
          onBlur={() => {
            if (open) close()
          }}
        >
          <span className={current ? 'e-select-value' : 'e-select-value is-placeholder'}>
            {current ? current.label : placeholder}
          </span>
          <CaretDown className="e-select-caret" aria-hidden="true" />
        </button>
        <FormValue
          name={props.name}
          value={value === null ? (props.name ? '' : null) : String(value)}
          required={props.required}
          disabled={disabled}
          onFocus={() => trigger.current?.focus()}
        />
        <OptionList
          listId={listId}
          label={props['aria-label']}
          labelledBy={labelledBy}
          entries={options.map((option, index) => ({ option, index }))}
          active={open ? active : -1}
          value={value}
          open={open}
          placement={placement}
          popupRef={popup}
          onPick={commit}
          onHover={setActive}
        />
      </div>
      <FieldNotes ids={ids} hint={props.hint} error={props.error} />
    </div>
  )
}

function apply(
  event: KeyboardEvent,
  result: ListKeyResult,
  actions: {
    show: (index: number) => void
    move: (index: number) => void
    commit: (index: number) => void
    close: () => void
    type?: (char: string) => void
  },
) {
  switch (result.type) {
    case 'ignore':
      return
    case 'open':
      event.preventDefault()
      actions.show(result.active)
      return
    case 'move':
      event.preventDefault()
      actions.move(result.active)
      return
    case 'commit':
      if (result.preventDefault) event.preventDefault()
      actions.commit(result.active)
      return
    case 'close':
      event.preventDefault()
      event.stopPropagation()
      actions.close()
      return
    case 'type':
      event.preventDefault()
      actions.type?.(result.char)
  }
}

function SearchSelect<V extends SelectValue>(props: SelectProps<V>) {
  const { options, disabled, size, className, placeholder = messages.select.placeholder } = props
  const ids = useFieldIds(props)
  const outsideLabel = useOutsideLabel(ids.controlId, !ids.labelledBy && !props['aria-label'])
  const labelledBy = ids.labelledBy ?? outsideLabel
  const [value, setValue, reset] = useSelectValue(props)
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const [query, setQuery] = useState<string | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const wrap = useRef<HTMLDivElement>(null)
  const popup = useRef<HTMLDivElement>(null)
  const entries = options
    .map((option, index) => ({ option, index }))
    .filter(({ option }) => query === null || matches(option.label, query))
  const items = entries.map((entry) => entry.option)
  const selected = entries.findIndex((entry) => entry.option.value === value)
  const current = options.find((option) => option.value === value)
  const listId = `${ids.controlId}-list`
  const activeEntry = open && active >= 0 ? entries[active] : undefined
  const activeId = activeEntry ? `${listId}-${activeEntry.index}` : undefined
  const placement = useAnchoredPopup(open, input, popupSize)

  const show = (position: number) => {
    setOpen(true)
    setActive(position)
  }
  const close = () => {
    setOpen(false)
    setActive(-1)
    setQuery(null)
  }
  const commit = (position: number) => {
    const option = entries[position]?.option
    if (option && !option.disabled && option.value !== value) setValue(option.value)
    close()
  }

  useFormReset(input, reset)
  useOutsidePointer(open, [wrap], close)
  useActiveIntoView(open, activeId)

  const onChange = (event: ChangeEvent<HTMLInputElement>) => {
    const text = event.target.value
    setQuery(text)
    setOpen(true)
    setActive(firstEnabled(options.filter((option) => matches(option.label, text))))
  }

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    const result = comboboxKey(event, { open, active, selected, items })
    if (result.type === 'commit' && !result.preventDefault && query === null) {
      close()
      return
    }
    apply(event, result, { show, move: setActive, commit, close })
  }

  const results = open && query !== null ? plural(entries.length, messages.select.results) : ''

  return (
    <div ref={wrap} className={className ? `e-field e-select ${className}` : 'e-field e-select'}>
      <FieldLabel ids={ids} label={props.label} hideLabel={props.hideLabel} />
      <div className="e-select-anchor">
        <input
          ref={input}
          type="text"
          id={ids.controlId}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={open}
          aria-controls={listId}
          aria-activedescendant={activeId}
          aria-labelledby={labelledBy}
          aria-label={props['aria-label']}
          aria-describedby={ids.describedBy}
          aria-invalid={props.error ? true : undefined}
          aria-required={props.required ? true : undefined}
          autoComplete="off"
          spellCheck={false}
          size={1}
          disabled={disabled}
          className={`e-select-trigger e-select-search ${sizeClass(size)}`}
          placeholder={open ? messages.select.searchPlaceholder : placeholder}
          value={query ?? current?.label ?? ''}
          onChange={onChange}
          onFocus={(event) => event.target.select()}
          onClick={() => {
            if (!open) show(startIndex(items, selected))
          }}
          onKeyDown={onKeyDown}
          onBlur={() => {
            if (open || query !== null) close()
          }}
        />
        <CaretDown className="e-select-caret" aria-hidden="true" />
        <FormValue
          name={props.name}
          value={value === null ? (props.name ? '' : null) : String(value)}
          required={props.required}
          disabled={disabled}
          onFocus={() => input.current?.focus()}
        />
        <OptionList
          listId={listId}
          label={props['aria-label']}
          labelledBy={labelledBy}
          entries={entries}
          active={open ? active : -1}
          value={value}
          open={open}
          placement={placement}
          popupRef={popup}
          footer={
            entries.length === 0 ? <p className="e-listbox-empty">{messages.select.noResults}</p> : null
          }
          onPick={commit}
          onHover={setActive}
        />
        <span role="status" className="e-visually-hidden">
          {results}
        </span>
      </div>
      <FieldNotes ids={ids} hint={props.hint} error={props.error} />
    </div>
  )
}
