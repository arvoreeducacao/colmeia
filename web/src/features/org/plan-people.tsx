import { MagnifyingGlass } from '@phosphor-icons/react'
import { type DragEvent, useId, useState } from 'react'
import type { OfficePlan } from '../../../../src/org/plan.js'
import type { PeopleRow } from '../../../../src/profile/profile.js'
import { interpolate, normalize, plural } from '../../i18n/format.js'
import { Avatar } from '../../ui/avatar.js'
import { messages } from './messages.js'
import { type DeskPlace, seatOf } from './plan-edit.js'

const text = messages.planEditor.people
const listLimit = 60

export const personDragType = 'application/x-colmeia-person'

export function readDraggedPerson(event: DragEvent): string | null {
  const value = event.dataTransfer.getData(personDragType)
  return value || null
}

export function carriesPerson(event: DragEvent): boolean {
  return Array.from(event.dataTransfer.types).includes(personDragType)
}

type Filter = 'all' | 'unseated'

export function visiblePeople(
  plan: OfficePlan,
  rows: readonly PeopleRow[],
  query: string,
  filter: Filter,
): { person: PeopleRow; seat: DeskPlace | undefined }[] {
  const wanted = normalize(query)
  return rows
    .filter((person) => person.group !== 'left')
    .filter(
      (person) =>
        !wanted ||
        [person.name, person.preferredName ?? '', person.teamName ?? ''].some((field) =>
          normalize(field).includes(wanted),
        ),
    )
    .map((person) => ({ person, seat: seatOf(plan, person.id) }))
    .filter((entry) => filter === 'all' || !entry.seat)
    .sort(
      (a, b) =>
        Number(Boolean(a.seat)) - Number(Boolean(b.seat)) || a.person.name.localeCompare(b.person.name),
    )
}

export function PeoplePanel({
  plan,
  rows,
  deskLabel,
  onAssign,
  onLocate,
}: {
  plan: OfficePlan
  rows: readonly PeopleRow[]
  deskLabel: string | null
  onAssign: (personId: string) => void
  onLocate: (place: DeskPlace) => void
}) {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const id = useId()
  const entries = visiblePeople(plan, rows, query, filter)
  const unseated = visiblePeople(plan, rows, '', 'unseated').length
  const shown = entries.slice(0, listLimit)

  return (
    <section className="pln-section pln-people" aria-labelledby={`${id}-title`}>
      <header className="pln-section-head">
        <h2 id={`${id}-title`}>{text.heading}</h2>
        <span className="pln-hint">{plural(unseated, text.unseated)}</span>
      </header>
      <p className="pln-hint" id={`${id}-hint`}>
        {deskLabel ? interpolate(text.hintDesk, { label: deskLabel }) : text.hint}
      </p>
      <label className="pln-search" htmlFor={`${id}-search`}>
        <MagnifyingGlass aria-hidden="true" />
        <span className="e-visually-hidden">{text.search}</span>
        <input
          id={`${id}-search`}
          type="search"
          placeholder={text.search}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </label>
      <fieldset className="e-seg pln-people-filter">
        <legend className="e-visually-hidden">{text.filter}</legend>
        {(['all', 'unseated'] as const).map((option) => (
          <button
            key={option}
            type="button"
            className={filter === option ? 'on' : undefined}
            aria-pressed={filter === option}
            onClick={() => setFilter(option)}
          >
            {text.filters[option]}
          </button>
        ))}
      </fieldset>
      {shown.length === 0 ? (
        <p className="pln-hint">
          {query.trim() ? interpolate(text.noMatch, { query: query.trim() }) : text.empty}
        </p>
      ) : (
        <ul className="pln-list pln-people-list" aria-describedby={`${id}-hint`}>
          {shown.map(({ person, seat }) => {
            const where = seat
              ? interpolate(text.sitsAt, { label: seat.desk.label, floor: seat.floor.name })
              : text.noDesk
            const label = deskLabel
              ? interpolate(text.assign, { name: person.name, label: deskLabel })
              : seat
                ? interpolate(text.locate, { name: person.name, where })
                : interpolate(text.drag, { name: person.name })
            return (
              <li key={person.id}>
                <button
                  type="button"
                  draggable
                  className={seat ? undefined : 'is-unseated'}
                  aria-label={label}
                  title={label}
                  onDragStart={(event) => {
                    event.dataTransfer.setData(personDragType, person.id)
                    event.dataTransfer.effectAllowed = 'move'
                  }}
                  onClick={() => {
                    if (deskLabel) onAssign(person.id)
                    else if (seat) onLocate(seat)
                  }}
                >
                  <Avatar name={person.name} size="sm" />
                  <span className="pln-person">
                    <b>{person.name}</b>
                    <small>{[person.teamName, where].filter(Boolean).join(' · ')}</small>
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
      {entries.length > shown.length ? (
        <p className="pln-hint">{interpolate(text.more, { count: String(entries.length - shown.length) })}</p>
      ) : null}
    </section>
  )
}
