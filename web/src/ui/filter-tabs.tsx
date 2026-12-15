export type FilterTab<Id extends string> = { id: Id; label: string; count?: number }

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
  return (
    <fieldset className="e-tabs">
      <legend className="e-visually-hidden">{label}</legend>
      {tabs.map((tab) => (
        <button
          key={tab.id}
          type="button"
          className={tab.id === value ? 'on' : undefined}
          aria-pressed={tab.id === value}
          onClick={() => onChange(tab.id)}
        >
          {tab.label}
          {tab.count === undefined ? null : <b className="e-num">{tab.count.toLocaleString('pt-BR')}</b>}
        </button>
      ))}
    </fieldset>
  )
}
