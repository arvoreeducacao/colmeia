import { MagnifyingGlass, UsersThree } from '@phosphor-icons/react'
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import {
  type PeopleGroup,
  type PeopleList,
  type PeopleRow,
  peopleGroups,
} from '../../../../src/profile/profile.js'
import { useResource } from '../../api/use-resource.js'
import { formatCalendarDate, interpolate, normalize, plural } from '../../i18n/format.js'
import { PageHeader } from '../../shell/page-header.js'
import { Avatar } from '../../ui/avatar.js'
import { EmptyState } from '../../ui/empty-state.js'
import { FilterTabs } from '../../ui/filter-tabs.js'
import { ResourceView } from '../../ui/resource-view.js'
import { loadPeople } from './load.js'
import { messages } from './messages.js'

const text = messages.people

export function parseGroup(value: string | null): PeopleGroup {
  return peopleGroups.find((group) => group === value) ?? 'active'
}

export function peopleMeta(counts: PeopleList['counts']): string {
  return [
    plural(counts.active, text.counts.active),
    plural(counts.on_leave, text.counts.on_leave),
    plural(counts.arriving, text.counts.arriving),
  ]
    .filter(Boolean)
    .join(' · ')
}

export function filterRows(rows: readonly PeopleRow[], group: PeopleGroup, query: string): PeopleRow[] {
  const wanted = normalize(query)
  return rows.filter(
    (row) =>
      row.group === group &&
      (!wanted ||
        [row.name, row.preferredName ?? '', row.positionTitle ?? '', row.teamName ?? ''].some((field) =>
          normalize(field).includes(wanted),
        )),
  )
}

function dateColumn(group: PeopleGroup): 'startDate' | 'endDate' | null {
  if (group === 'arriving') return 'startDate'
  if (group === 'left') return 'endDate'
  return null
}

function Row({ row, extra }: { row: PeopleRow; extra: 'startDate' | 'endDate' | null }) {
  const extraValue = extra ? row[extra] : null
  return (
    <tr>
      <td data-label={text.columns.person}>
        <Link className="pp-who" to={`/people/${row.id}`}>
          <Avatar name={row.name} size="sm" />
          <b>{row.name}</b>
        </Link>
      </td>
      <td data-label={text.columns.position}>{row.positionTitle ?? <span className="e-muted">—</span>}</td>
      <td data-label={text.columns.level}>
        {row.level ? <span className="pp-level">{row.level}</span> : <span className="e-muted">—</span>}
      </td>
      <td data-label={text.columns.team}>{row.teamName ?? <span className="e-muted">—</span>}</td>
      <td data-label={text.columns.leader}>
        {row.leader ? (
          <Link className="pp-link" to={`/people/${row.leader.id}`}>
            {row.leader.name}
          </Link>
        ) : (
          <span className="e-muted">—</span>
        )}
      </td>
      {extra ? (
        <td data-label={text.columns[extra]} className="e-num">
          {extraValue ? formatCalendarDate(extraValue) : <span className="e-muted">—</span>}
        </td>
      ) : null}
    </tr>
  )
}

export function PeopleContent({
  list,
  group,
  onGroup,
}: {
  list: PeopleList
  group: PeopleGroup
  onGroup: (group: PeopleGroup) => void
}) {
  const [query, setQuery] = useState('')
  const rows = filterRows(list.rows, group, query)
  const searching = query.trim().length > 0
  const extra = dateColumn(group)
  return (
    <>
      <PageHeader
        title={text.title}
        meta={peopleMeta(list.counts)}
        actions={
          <label className="pp-search">
            <MagnifyingGlass aria-hidden="true" />
            <span className="e-visually-hidden">{text.search}</span>
            <input
              type="search"
              placeholder={text.search}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
        }
      />
      <div className="e-body pp-body">
        <FilterTabs
          label={text.tabs.label}
          value={group}
          onChange={onGroup}
          tabs={peopleGroups.map((id) => ({ id, label: text.tabs[id], count: list.counts[id] }))}
        />
        <p className="e-visually-hidden" role="status">
          {searching ? plural(rows.length, text.results) : ''}
        </p>
        {rows.length === 0 ? (
          searching ? (
            <p className="pp-note">{interpolate(text.noMatch, { query: query.trim() })}</p>
          ) : (
            <EmptyState icon={UsersThree} title={text.empty.title} text={text.empty.text} />
          )
        ) : (
          <table className="e-tbl pp-table">
            <thead>
              <tr>
                <th scope="col">{text.columns.person}</th>
                <th scope="col">{text.columns.position}</th>
                <th scope="col">{text.columns.level}</th>
                <th scope="col">{text.columns.team}</th>
                <th scope="col">{text.columns.leader}</th>
                {extra ? <th scope="col">{text.columns[extra]}</th> : null}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <Row key={row.id} row={row} extra={extra} />
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  )
}

export function PeoplePage() {
  const [params, setParams] = useSearchParams()
  const list = useResource(loadPeople)
  const group = parseGroup(params.get('group'))
  const onGroup = (next: PeopleGroup) =>
    setParams(next === 'active' ? {} : { group: next }, { replace: true })
  if (list.status === 'ready') return <PeopleContent list={list.data} group={group} onGroup={onGroup} />
  return (
    <>
      <PageHeader title={text.title} />
      <div className="e-body">
        <ResourceView resource={list} loading={text.loading} shape="table" error={text.error}>
          {() => null}
        </ResourceView>
      </div>
    </>
  )
}
