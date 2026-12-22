import { interpolate, normalize } from '../../i18n/format.js'
import { Select } from '../../ui/select.js'
import { createEntry, DuplicateName, type EntryKind } from './api.js'
import { positionsMessages } from './messages.js'

const t = positionsMessages.pick

export const NEW_ENTRY = 'new:'
const NO_ENTRY = 'none'

export type PickOption = { id: string; label: string; archived?: boolean }

export class ArchivedName extends Error {
  constructor(readonly entryName: string) {
    super('archived_name')
  }
}

export const newNameOf = (value: string | null): string | null =>
  value?.startsWith(NEW_ENTRY) ? value.slice(NEW_ENTRY.length) : null

const createLabels: Record<EntryKind, string> = {
  position: t.createPosition,
  seniority: t.createSeniority,
}

export const newOption = (kind: EntryKind, name: string) => ({
  value: `${NEW_ENTRY}${name}`,
  label: interpolate(createLabels[kind], { name }),
})

export function pickOptions(kind: EntryKind, entries: readonly PickOption[], value: string | null) {
  const options = entries
    .filter((entry) => !entry.archived || entry.id === value)
    .map((entry) => ({ value: entry.id, label: entry.label }))
  if (kind === 'position') options.sort((a, b) => a.label.localeCompare(b.label, 'pt-BR'))
  const created = newNameOf(value)
  return created === null ? options : [...options, { value: `${NEW_ENTRY}${created}`, label: created }]
}

export function createdOption(kind: EntryKind, options: readonly { label: string }[], query: string) {
  if (query.length < 2 || options.some((option) => normalize(option.label) === normalize(query))) return null
  return newOption(kind, query)
}

export async function settlePick(
  kind: EntryKind,
  value: string | null,
  create: (kind: EntryKind, name: string) => Promise<string> = createEntry,
): Promise<string | null> {
  const name = newNameOf(value)
  if (name === null) return value
  try {
    return await create(kind, name)
  } catch (error) {
    if (!(error instanceof DuplicateName)) throw error
    if (error.existing.mergedInto) throw error
    if (error.existing.archived) throw new ArchivedName(error.existing.name)
    return error.existing.id
  }
}

export function settleOnce(settle: typeof settlePick = settlePick) {
  const created = new Map<string, Promise<string | null>>()
  return (kind: EntryKind, value: string | null): Promise<string | null> => {
    if (newNameOf(value) === null) return Promise.resolve(value)
    const key = `${kind} ${value}`
    const known = created.get(key) ?? settle(kind, value)
    created.set(key, known)
    return known
  }
}

export function pickProblem(error: unknown, fallback: string): string {
  if (error instanceof ArchivedName) return interpolate(t.archived, { name: error.entryName })
  if (error instanceof DuplicateName && error.existing.mergedInto)
    return interpolate(positionsMessages.dialog.duplicateMerged, {
      name: error.existing.name,
      into: error.existing.mergedInto,
    })
  return fallback
}

type FieldProps = {
  value: string | null
  onChange: (value: string | null) => void
  label?: string
  placeholder?: string
  error?: string
}

export function PositionField({
  positions,
  value,
  onChange,
  label = t.position,
  placeholder = t.positionPlaceholder,
  error,
}: FieldProps & { positions: readonly { id: string; title: string; archived?: boolean }[] }) {
  const options = pickOptions(
    'position',
    positions.map(({ id, title, archived }) => ({ id, label: title, archived })),
    value,
  )
  return (
    <Select
      label={label}
      placeholder={placeholder}
      searchable
      value={value}
      error={error}
      options={options}
      createOption={(query) => createdOption('position', options, query)}
      onChange={onChange}
    />
  )
}

export function SeniorityField({
  seniorities,
  value,
  onChange,
  label = t.seniority,
  placeholder = t.seniorityPlaceholder,
  hint = t.seniorityHint,
  hideLabel,
  error,
}: FieldProps & {
  hideLabel?: boolean
  seniorities: readonly { id: string; name: string; archived?: boolean }[]
  hint?: string
}) {
  const options = pickOptions(
    'seniority',
    seniorities.map(({ id, name, archived }) => ({ id, label: name, archived })),
    value,
  )
  return (
    <Select
      label={label}
      hideLabel={hideLabel}
      hint={hint}
      placeholder={placeholder}
      searchable
      value={value}
      error={error}
      options={value ? [{ value: NO_ENTRY, label: t.noSeniority }, ...options] : options}
      createOption={(query) => createdOption('seniority', options, query)}
      onChange={(next) => onChange(next === NO_ENTRY ? null : next)}
    />
  )
}
