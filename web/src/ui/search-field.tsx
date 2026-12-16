import { MagnifyingGlass } from '@phosphor-icons/react'

export function SearchField({
  label,
  value,
  onChange,
  className,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  className?: string
}) {
  return (
    <label className={className ? `e-search ${className}` : 'e-search'}>
      <MagnifyingGlass aria-hidden="true" />
      <span className="e-visually-hidden">{label}</span>
      <input
        type="search"
        placeholder={label}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  )
}

export function SearchFieldBone() {
  return (
    <div className="e-toolbar" aria-hidden="true">
      <i className="sk-bone e-search-bone" />
    </div>
  )
}
