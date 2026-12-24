import { useMemo } from 'react'
import { interpolate, plural } from '../../i18n/format.js'
import { byNumber, byText, DataTable, dataColumns } from '../../ui/data-table.js'
import { FilterBar } from '../../ui/filter-bar.js'
import { ListEmpty } from '../../ui/list-empty.js'
import { ListLink, useUrlFilters } from '../../ui/list-link.js'
import { matches } from '../../ui/listbox.js'
import { SearchField } from '../../ui/search-field.js'
import { Select } from '../../ui/select.js'
import { type Challenge, challengeKinds, challengeLevels } from './api/schemas.js'
import { challengePath } from './coding-nav.js'
import { messages } from './messages.js'

const text = messages.challenges
const ALL = 'all'
const PAGE_SIZE = 25
const column = dataColumns<Challenge>()

export const areasOf = (challenges: readonly Challenge[]) =>
  [...new Set(challenges.flatMap((challenge) => challenge.area ?? []))].sort((a, b) => a.localeCompare(b))

export const averageLabel = ({ averagePassed }: Challenge['usage']) =>
  averagePassed === null
    ? text.noAverage
    : interpolate(text.average, { percent: Math.round(averagePassed * 100) })

const columns = column.columns([
  column.accessor('title', {
    id: 'title',
    header: text.columns.title,
    sortFn: byText,
    meta: { label: text.columns.title },
    cell: ({ row }) => (
      <span className="rc-board-who">
        <ListLink to={challengePath(row.original.id)}>{row.original.title}</ListLink>
        <small>
          {row.original.area ?? text.noArea} · {plural(row.original.usage.attempts, text.used)}
        </small>
      </span>
    ),
  }),
  column.accessor((row) => (row.level ? challengeLevels.indexOf(row.level) : -1), {
    id: 'level',
    header: text.columns.level,
    sortFn: byNumber,
    meta: { label: text.columns.level },
    cell: ({ row }) => (row.original.level ? text.levels[row.original.level] : text.noLevel),
  }),
  column.accessor((row) => text.kinds[row.kind], {
    id: 'kind',
    header: text.columns.kind,
    sortFn: byText,
    meta: { label: text.columns.kind },
  }),
  column.accessor('durationMinutes', {
    id: 'minutes',
    header: text.columns.minutes,
    sortFn: byNumber,
    meta: { label: text.columns.minutes, numeric: true },
    cell: ({ row }) => plural(row.original.durationMinutes, text.minutes),
  }),
  column.accessor((row) => row.usage.averagePassed ?? -1, {
    id: 'average',
    header: text.columns.average,
    sortFn: byNumber,
    meta: { label: text.columns.average, numeric: true },
    cell: ({ row }) => averageLabel(row.original.usage),
  }),
  column.accessor((row) => row.checks.length, {
    id: 'hidden',
    header: text.columns.hidden,
    sortFn: byNumber,
    meta: { label: text.columns.hidden, numeric: true },
  }),
])

export function ChallengeList({ challenges }: { challenges: readonly Challenge[] }) {
  const [filters, change] = useUrlFilters({ q: '', area: ALL, level: ALL, kind: ALL })
  const areas = useMemo(() => areasOf(challenges), [challenges])
  const shown = challenges.filter(
    (challenge) =>
      matches(`${challenge.title} ${challenge.area ?? ''}`, filters.q) &&
      (filters.area === ALL || challenge.area === filters.area) &&
      (filters.level === ALL || challenge.level === filters.level) &&
      (filters.kind === ALL || challenge.kind === filters.kind),
  )
  const clear = () => change({ q: '', area: ALL, level: ALL, kind: ALL })
  return (
    <>
      <FilterBar
        label={text.filters.label}
        count={plural(shown.length, text.summary)}
        filtering={
          [filters.area, filters.level, filters.kind].some((value) => value !== ALL) || filters.q !== ''
        }
        onClear={clear}
      >
        <SearchField label={text.filters.search} value={filters.q} onChange={(q) => change({ q })} />
        {areas.length > 0 ? (
          <Select
            label={text.filters.area}
            hideLabel
            options={[
              { value: ALL, label: `${text.filters.area}: ${text.filters.allAreas}` },
              ...areas.map((area) => ({ value: area, label: area })),
            ]}
            value={filters.area}
            onChange={(area) => change({ area })}
          />
        ) : null}
        <Select
          label={text.filters.level}
          hideLabel
          options={[
            { value: ALL, label: `${text.filters.level}: ${text.filters.all}` },
            ...challengeLevels.map((level) => ({ value: level as string, label: text.levels[level] })),
          ]}
          value={filters.level}
          onChange={(level) => change({ level })}
        />
        <Select
          label={text.filters.kind}
          hideLabel
          options={[
            { value: ALL, label: `${text.filters.kind}: ${text.filters.all}` },
            ...challengeKinds.map((kind) => ({ value: kind as string, label: text.kinds[kind] })),
          ]}
          value={filters.kind}
          onChange={(kind) => change({ kind })}
        />
      </FilterBar>
      {shown.length === 0 ? (
        <ListEmpty title={text.filters.none} onClear={clear} />
      ) : (
        <DataTable
          className="e-stack"
          columns={columns}
          rows={shown}
          rowId={(row) => row.id}
          pageSize={PAGE_SIZE}
        />
      )}
    </>
  )
}
