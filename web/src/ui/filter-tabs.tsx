import { type Choice, ChoiceGroup } from './choice-group.js'

export type FilterTab<Id extends string> = Choice<Id>

export function FilterTabs<Id extends string>({
  label,
  tabs,
  value,
  onChange,
}: {
  label: string
  tabs: readonly FilterTab<Id>[]
  value: Id
  onChange: (id: Id) => void
}) {
  return <ChoiceGroup look="tabs" label={label} choices={tabs} value={value} onChange={onChange} />
}
