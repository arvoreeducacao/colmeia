import { MagnifyingGlass, UsersThree } from '@phosphor-icons/react'
import { useState } from 'react'
import { useSearchParams } from 'react-router'
import {
  type PeopleGroup,
  type PeopleList,
  type PeopleRow,
  peopleGroups,
} from '../../../../src/profile/profile.js'
import { useResource } from '../../api/use-resource.js'
import { interpolate, normalize, plural } from '../../i18n/format.js'
import { PageHeader } from '../../shell/page-header.js'
import { EmptyState } from '../../ui/empty-state.js'
import { FilterBar } from '../../ui/filter-bar.js'
import { FilterTabs } from '../../ui/filter-tabs.js'
import { ListEmpty } from '../../ui/list-empty.js'
import { ModelHead } from '../../ui/model-head.js'
import { ResourceView } from '../../ui/resource-view.js'
import { Select } from '../../ui/select.js'
import { Skeleton } from '../../ui/skeleton.js'
import { loadPeople } from './load.js'
import { messages } from './messages.js'
import { type ExtraColumn, PeopleTable } from './people-table.js'

const text = messages.people

export type PeopleFilters = { team: string | null; level: string | null }

export const noFilters: PeopleFilters = { team: null, level: null }

const byName = new Intl.Collator('pt-BR', { sensitivity: 'base' })

export function parseFilters(params: URLSearchParams): PeopleFilters {
  return { team: params.get('team') || null, level: params.get('level') || null }
}

export function filterParams(group: PeopleGroup, filters: PeopleFilters): Record<string, string> {
  const params: Record<string, string> = {}
  if (group !== 'active') params.group = group
  if (filters.team) params.team = filters.team
  if (filters.level) params.level = filters.level
  return params
}

export function filterOptions(
  rows: readonly PeopleRow[],
  group: PeopleGroup,
  filters: PeopleFilters = noFilters,
): { teams: string[]; levels: string[] } {
  const inGroup = rows.filter((row) => row.group === group)
  const unique = (values: (string | null)[], selected: string | null) =>
    [...new Set([...values, selected].filter((value): value is string => Boolean(value)))].sort(
      byName.compare,
    )
  return {
    teams: unique(
      inGroup.map((row) => row.teamName),
      filters.team,
    ),
    levels: unique(
      inGroup.map((row) => row.level),
      filters.level,
    ),
  }
}

export function parseGroup(value: string | null): PeopleGroup {
  return peopleGroups.find((group) => group === value) ?? 'active'
}

const isGroupShown = (group: PeopleGroup, counts: PeopleList['counts'] | undefined) =>
  group !== 'on_leave' || (counts?.on_leave ?? 0) > 0

export function filterRows(
  rows: readonly PeopleRow[],
  group: PeopleGroup,
  query: string,
  filters: PeopleFilters = noFilters,
): PeopleRow[] {
  const wanted = normalize(query)
  return rows.filter(
    (row) =>
      row.group === group &&
      (!filters.team || row.teamName === filters.team) &&
      (!filters.level || row.level === filters.level) &&
      (!wanted ||
        [row.name, row.preferredName ?? '', row.positionTitle ?? '', row.teamName ?? ''].some((field) =>
          normalize(field).includes(wanted),
        )),
  )
}

export function PeopleSummary({ counts }: { counts: PeopleList['counts'] }) {
  const rest = [
    plural(counts.on_leave, text.summary.on_leave),
    plural(counts.arriving, text.summary.arriving),
  ].filter(Boolean)
  return (
    <>
      <b>{plural(counts.active, text.summary.active)}</b>
      {rest.length > 0 ? `, ${rest.join(text.summary.and)}.` : '.'}
    </>
  )
}

function dateColumn(group: PeopleGroup): ExtraColumn {
  if (group === 'arriving') return 'startDate'
  if (group === 'left') return 'endDate'
  return null
}

function PeopleFilterBar({
  rows,
  group,
  filters,
  onFilters,
  count,
}: {
  rows: readonly PeopleRow[]
  group: PeopleGroup
  filters: PeopleFilters
  onFilters: (filters: PeopleFilters) => void
  count: string
}) {
  const options = filterOptions(rows, group, filters)
  const filtering = Boolean(filters.team || filters.level)
  return (
    <FilterBar
      label={text.filters.label}
      count={count}
      filtering={filtering}
      onClear={() => onFilters(noFilters)}
    >
      <Select
        label={text.filters.team}
        hideLabel
        size="sm"
        className="pp-filter"
        value={filters.team ?? ''}
        options={[
          { value: '', label: text.filters.allTeams },
          ...options.teams.map((team) => ({ value: team, label: team })),
        ]}
        onChange={(team) => onFilters({ ...filters, team: team || null })}
      />
      <Select
        label={text.filters.level}
        hideLabel
        size="sm"
        className="pp-filter"
        value={filters.level ?? ''}
        options={[
          { value: '', label: text.filters.allLevels },
          ...options.levels.map((level) => ({ value: level, label: level })),
        ]}
        onChange={(level) => onFilters({ ...filters, level: level || null })}
      />
    </FilterBar>
  )
}

export function PeopleContent({
  list,
  group: wantedGroup,
  onGroup,
  filters = noFilters,
  onFilters = () => undefined,
}: {
  list: PeopleList | null
  group: PeopleGroup
  onGroup: (group: PeopleGroup) => void
  filters?: PeopleFilters
  onFilters?: (filters: PeopleFilters) => void
}) {
  const [query, setQuery] = useState('')
  const group = !list || isGroupShown(wantedGroup, list.counts) ? wantedGroup : 'active'
  const rows = list ? filterRows(list.rows, group, query, filters) : []
  const searching = query.trim().length > 0
  const filtering = Boolean(filters.team || filters.level)
  const extra = dateColumn(group)
  return (
    <>
      <PageHeader title={text.title} />
      <div className="e-body pp-body">
        <div className="e-model pp-model">
          <ModelHead
            eyebrow={text.eyebrow}
            title={text.title}
            summary={list ? <PeopleSummary counts={list.counts} /> : null}
            pending={!list}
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
          <div className="pp-list">
            <FilterTabs
              label={text.tabs.label}
              value={group}
              onChange={onGroup}
              tabs={peopleGroups
                .filter((id) => isGroupShown(id, list?.counts))
                .map((id) => ({ id, label: text.tabs[id], count: list?.counts[id] ?? 0 }))}
              countsLoading={!list}
            />
            {!list || list.counts[group] > 0 ? (
              <PeopleFilterBar
                rows={list?.rows ?? []}
                group={group}
                filters={filters}
                onFilters={onFilters}
                count={list ? plural(rows.length, text.filters.count) : ''}
              />
            ) : null}
            <p className="e-visually-hidden" role="status">
              {list && (searching || filtering) ? plural(rows.length, text.results) : ''}
            </p>
            {!list ? (
              <Skeleton shape="table" avatar columns={6} rows={10} label={text.loading} />
            ) : rows.length === 0 ? (
              searching ? (
                <ListEmpty
                  title={interpolate(text.noMatch, { query: query.trim() })}
                  clears="search"
                  onClear={() => setQuery('')}
                />
              ) : filtering ? (
                <ListEmpty title={text.filters.noMatch} onClear={() => onFilters(noFilters)} />
              ) : (
                <EmptyState icon={UsersThree} title={text.empty.title} text={text.empty.text} />
              )
            ) : (
              <PeopleTable rows={rows} extra={extra} />
            )}
          </div>
        </div>
      </div>
    </>
  )
}

export function PeoplePage() {
  const [params, setParams] = useSearchParams()
  const list = useResource(loadPeople)
  const group = parseGroup(params.get('group'))
  const filters = parseFilters(params)
  const onGroup = (next: PeopleGroup) => setParams(filterParams(next, filters), { replace: true })
  const onFilters = (next: PeopleFilters) => setParams(filterParams(group, next), { replace: true })
  if (list.status === 'error')
    return (
      <>
        <PageHeader title={text.title} />
        <div className="e-body pp-body">
          <div className="e-model pp-model">
            <ModelHead eyebrow={text.eyebrow} title={text.title} />
            <div className="pp-list">
              <ResourceView
                resource={list}
                loading={text.loading}
                shape="table"
                avatar
                columns={6}
                rows={10}
                error={text.error}
              >
                {() => null}
              </ResourceView>
            </div>
          </div>
        </div>
      </>
    )
  return (
    <PeopleContent
      list={list.status === 'ready' ? list.data : null}
      group={group}
      onGroup={onGroup}
      filters={filters}
      onFilters={onFilters}
    />
  )
}
