import { CaretDown, Check } from '@phosphor-icons/react'
import { Command } from 'cmdk'
import { Popover, Select as SelectPrimitive } from 'radix-ui'
import { useEffect, useRef, useState } from 'react'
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
import { matches } from './listbox.js'
import { messages } from './messages.js'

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
  createOption?: (query: string) => SelectOption<V> | null
  size?: ControlSize
  className?: string
}

export const searchThreshold = 10

export function itemKey(value: SelectValue): string {
  return `v:${String(value)}`
}

export function optionOf<V extends SelectValue>(
  options: readonly SelectOption<V>[],
  key: string,
): SelectOption<V> | undefined {
  return options.find((option) => itemKey(option.value) === key)
}

export function Select<V extends SelectValue>(props: SelectProps<V>) {
  const searchable = props.searchable ?? props.options.length > searchThreshold
  return searchable ? <SearchSelect {...props} /> : <PlainSelect {...props} />
}

function useSelectValue<V extends SelectValue>(props: SelectProps<V>) {
  const { onChange } = props
  return useControllable<V | null>(props.value, props.defaultValue ?? null, (next) => {
    if (next !== null) onChange?.(next)
  })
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

function fieldClass(className: string | undefined) {
  return className ? `e-field e-select ${className}` : 'e-field e-select'
}

function useSelectField<V extends SelectValue>(props: SelectProps<V>) {
  const ids = useFieldIds(props)
  const outsideLabel = useOutsideLabel(ids.controlId, !ids.labelledBy && !props['aria-label'])
  const [value, setValue, reset] = useSelectValue(props)
  const current = props.options.find((option) => option.value === value)
  return { ids, labelledBy: ids.labelledBy ?? outsideLabel, value, setValue, reset, current }
}

function TriggerValue({ label, placeholder }: { label: string | undefined; placeholder: string }) {
  return (
    <>
      <span className={label === undefined ? 'e-select-value is-placeholder' : 'e-select-value'}>
        {label ?? placeholder}
      </span>
      <CaretDown className="e-select-caret" aria-hidden="true" />
    </>
  )
}

function PlainSelect<V extends SelectValue>(props: SelectProps<V>) {
  const { options, disabled, size, className, placeholder = messages.select.placeholder } = props
  const { ids, labelledBy, value, setValue, reset, current } = useSelectField(props)
  const trigger = useRef<HTMLButtonElement>(null)
  useFormReset(trigger, reset)

  return (
    <div className={fieldClass(className)}>
      <FieldLabel ids={ids} label={props.label} hideLabel={props.hideLabel} />
      <div className="e-select-anchor">
        <SelectPrimitive.Root
          value={value === null ? '' : itemKey(value)}
          disabled={disabled}
          onValueChange={(key) => {
            const option = optionOf(options, key)
            if (option && option.value !== value) setValue(option.value)
          }}
        >
          <SelectPrimitive.Trigger
            ref={trigger}
            id={ids.controlId}
            aria-labelledby={labelledBy}
            aria-label={props['aria-label']}
            aria-describedby={ids.describedBy}
            aria-invalid={props.error ? true : undefined}
            aria-required={props.required ? true : undefined}
            className={`e-select-trigger ${sizeClass(size)}`}
          >
            <TriggerValue label={current?.label} placeholder={placeholder} />
          </SelectPrimitive.Trigger>
          <SelectPrimitive.Portal>
            <SelectPrimitive.Content
              position="popper"
              sideOffset={4}
              collisionPadding={8}
              className="e-pop e-listbox-pop"
            >
              <SelectPrimitive.Viewport className="e-listbox">
                {options.map((option) => (
                  <SelectPrimitive.Item
                    key={String(option.value)}
                    value={itemKey(option.value)}
                    disabled={option.disabled}
                    className="e-option"
                  >
                    <SelectPrimitive.ItemText>{option.label}</SelectPrimitive.ItemText>
                    <SelectPrimitive.ItemIndicator>
                      <Check className="e-option-check" aria-hidden="true" />
                    </SelectPrimitive.ItemIndicator>
                  </SelectPrimitive.Item>
                ))}
              </SelectPrimitive.Viewport>
            </SelectPrimitive.Content>
          </SelectPrimitive.Portal>
        </SelectPrimitive.Root>
        <FormValue
          name={props.name}
          value={value === null ? (props.name ? '' : null) : String(value)}
          required={props.required}
          disabled={disabled}
          onFocus={() => trigger.current?.focus()}
        />
      </div>
      <FieldNotes ids={ids} hint={props.hint} error={props.error} />
    </div>
  )
}

export function searchFilter(_key: string, search: string, keywords?: string[]): number {
  return matches(keywords?.join(' ') ?? '', search) ? 1 : 0
}

function SearchSelect<V extends SelectValue>(props: SelectProps<V>) {
  const { options, disabled, size, className, placeholder = messages.select.placeholder } = props
  const { ids, labelledBy, value, setValue, reset, current } = useSelectField(props)
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const trigger = useRef<HTMLButtonElement>(null)
  const listId = `${ids.controlId}-list`
  const created = query.trim() && props.createOption ? props.createOption(query.trim()) : null
  const shown =
    created && !options.some((option) => option.value === created.value) ? [...options, created] : options
  const found = shown.filter((option) => option === created || matches(option.label, query)).length
  useFormReset(trigger, reset)

  const change = (next: boolean) => {
    setOpen(next)
    if (!next) setQuery('')
  }

  return (
    <div className={fieldClass(className)}>
      <FieldLabel ids={ids} label={props.label} hideLabel={props.hideLabel} />
      <div className="e-select-anchor">
        <Popover.Root open={open} onOpenChange={change}>
          <Popover.Trigger
            ref={trigger}
            type="button"
            id={ids.controlId}
            role="combobox"
            aria-haspopup="listbox"
            aria-controls={listId}
            aria-labelledby={labelledBy}
            aria-label={props['aria-label']}
            aria-describedby={ids.describedBy}
            aria-invalid={props.error ? true : undefined}
            aria-required={props.required ? true : undefined}
            disabled={disabled}
            data-searchable=""
            className={`e-select-trigger ${sizeClass(size)}`}
          >
            <TriggerValue label={current?.label} placeholder={placeholder} />
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Content
              align="start"
              sideOffset={4}
              collisionPadding={8}
              className="e-pop e-listbox-pop e-command-pop"
            >
              <Command filter={searchFilter} label={props['aria-label']} loop>
                <Command.Input
                  className="e-command-input"
                  placeholder={messages.select.searchPlaceholder}
                  value={query}
                  onValueChange={setQuery}
                />
                <Command.List id={listId} className="e-listbox">
                  <Command.Empty className="e-listbox-empty">{messages.select.noResults}</Command.Empty>
                  {shown.map((option) => (
                    <Command.Item
                      key={String(option.value)}
                      value={itemKey(option.value)}
                      keywords={option === created ? [option.label, query] : [option.label]}
                      disabled={option.disabled}
                      className={option.value === value ? 'e-option is-current' : 'e-option'}
                      onSelect={() => {
                        if (option.value !== value) setValue(option.value)
                        change(false)
                      }}
                    >
                      <span className="e-option-label">{option.label}</span>
                      {option.value === value ? (
                        <Check className="e-option-check" aria-hidden="true" />
                      ) : null}
                    </Command.Item>
                  ))}
                </Command.List>
              </Command>
              <span role="status" className="e-visually-hidden">
                {query ? plural(found, messages.select.results) : ''}
              </span>
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
        <FormValue
          name={props.name}
          value={value === null ? (props.name ? '' : null) : String(value)}
          required={props.required}
          disabled={disabled}
          onFocus={() => trigger.current?.focus()}
        />
      </div>
      <FieldNotes ids={ids} hint={props.hint} error={props.error} />
    </div>
  )
}
