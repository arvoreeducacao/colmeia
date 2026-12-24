import { ToggleGroup } from 'radix-ui'
import type { ReactNode } from 'react'
import { useStrip } from './strip.js'

export type Choice<Id extends string> = { id: Id; label: string; count?: number; mark?: ReactNode }

export type ChoiceLook = 'tabs' | 'seg'

export function ChoiceGroup<Id extends string>({
  label,
  choices,
  value,
  onChange,
  look = 'seg',
  className,
  countsLoading = false,
  disabled = false,
}: {
  label: string
  choices: readonly Choice<Id>[]
  value: Id
  onChange: (id: Id) => void
  look?: ChoiceLook
  className?: string
  countsLoading?: boolean
  disabled?: boolean
}) {
  const base = look === 'tabs' ? 'e-tabs' : 'e-seg'
  const strip = useStrip<HTMLDivElement>(value)
  return (
    <ToggleGroup.Root
      ref={strip}
      type="single"
      aria-label={label}
      className={className ? `${base} ${className}` : base}
      value={value}
      disabled={disabled}
      onValueChange={(next) => {
        const choice = choices.find((item) => item.id === next)
        if (choice) onChange(choice.id)
      }}
    >
      {choices.map((choice) => (
        <ToggleGroup.Item
          key={choice.id}
          value={choice.id}
          className={choice.id === value ? 'on' : undefined}
        >
          {choice.mark}
          {choice.label}
          {countsLoading ? (
            <i className="sk-bone e-choice-count-bone" aria-hidden="true" />
          ) : choice.count === undefined ? null : (
            <b className="e-num">{choice.count.toLocaleString('pt-BR')}</b>
          )}
        </ToggleGroup.Item>
      ))}
    </ToggleGroup.Root>
  )
}
