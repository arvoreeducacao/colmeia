import { ArrowLeft, DownloadSimple, MagnifyingGlass, UsersThree } from '@phosphor-icons/react'
import { useMemo, useState } from 'react'
import { Link, useParams } from 'react-router'
import { useResource } from '../../api/use-resource.js'
import { interpolate, normalize, plural } from '../../i18n/format.js'
import { PageHeader } from '../../shell/page-header.js'
import { Avatar } from '../../ui/avatar.js'
import { Button } from '../../ui/button.js'
import { EmptyState } from '../../ui/empty-state.js'
import { FilterTabs } from '../../ui/filter-tabs.js'
import { HelpTip } from '../../ui/help-tip.js'
import { ResourceView } from '../../ui/resource-view.js'
import { loadTrackPeople, type TrackPeople, type TrainingRecord, type TrainingStage } from './api.js'
import { messages } from './messages.js'
import { progressPercent } from './track-view.js'
import { downloadText, trainingCsv } from './training-csv.js'

export type ProofFilter = 'all' | TrainingStage

const filters: ProofFilter[] = ['all', 'done', 'in_progress', 'not_started']
const stages: TrainingStage[] = ['done', 'in_progress', 'not_started']

export const peopleRoute = (trackId: string) => `/tracks/${encodeURIComponent(trackId)}/people`

export const teamRoute = (trackId: string) => `/me/tracks/${encodeURIComponent(trackId)}/team`

const listRoute = { everyone: peopleRoute, team: teamRoute }

export const personCertificateRoute = (
  trackId: string,
  personId: string,
  scope: TrackPeople['scope'] = 'everyone',
) => `${listRoute[scope](trackId)}/${encodeURIComponent(personId)}/certificate`

export function formatDay(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  return match ? `${match[3]}/${match[2]}/${match[1]}` : value
}

export function stageCounts(people: readonly TrainingRecord[]): Record<TrainingStage, number> {
  const counts: Record<TrainingStage, number> = { done: 0, in_progress: 0, not_started: 0 }
  for (const person of people) counts[person.stage] += 1
  return counts
}

export function filterPeople(people: readonly TrainingRecord[], filter: ProofFilter, query: string) {
  const needle = normalize(query)
  return people.filter(
    (person) =>
      (filter === 'all' || person.stage === filter) &&
      (needle === '' || normalize(`${person.name} ${person.email}`).includes(needle)),
  )
}

function Day({ value }: { value: string | null }) {
  return value ? <time dateTime={value}>{formatDay(value)}</time> : <span className="e-muted">—</span>
}

function Summary({ people }: { people: readonly TrainingRecord[] }) {
  const counts = stageCounts(people)
  const total = people.length
  const share = (count: number) => `${total === 0 ? 0 : (100 * count) / total}%`
  return (
    <section className="lr-proof-summary" aria-labelledby="lr-proof-summary-title">
      <h2 id="lr-proof-summary-title" className="lr-proof-big">
        {interpolate(messages.proof.summary, {
          done: counts.done,
          total,
          verb: plural(counts.done, messages.proof.concluded),
        })}
        <HelpTip label={messages.proof.helpLabel} text={messages.proof.help} />
      </h2>
      <span className="lr-proof-bar" aria-hidden="true">
        <i className="lr-proof-done" style={{ width: share(counts.done) }} />
        <i className="lr-proof-going" style={{ width: share(counts.in_progress) }} />
      </span>
      <ul className="lr-proof-legend" aria-label={messages.proof.legend.label}>
        {stages.map((stage) => (
          <li key={stage}>
            <i className={`lr-proof-swatch lr-proof-swatch-${stage}`} aria-hidden="true" />
            {plural(counts[stage], messages.proof.legend[stage])}
          </li>
        ))}
      </ul>
    </section>
  )
}

function Row({
  trackId,
  person,
  hasPrivacy,
  scope,
}: {
  trackId: string
  person: TrainingRecord
  hasPrivacy: boolean
  scope: TrackPeople['scope']
}) {
  const { columns } = messages.proof
  return (
    <tr>
      <td data-label={columns.person}>
        <span className="lr-proof-who">
          <Avatar name={person.name} personId={person.personId} size="sm" />
          <span className="lr-proof-name">
            <b>{person.name}</b>
            <span className="e-muted">{person.email}</span>
          </span>
        </span>
      </td>
      <td data-label={columns.lessons}>
        <span className="lr-proof-lessons">
          <span className="lr-bar lr-proof-lessons-bar" aria-hidden="true">
            <i style={{ width: `${progressPercent(person)}%` }} />
          </span>
          <span className="e-num">
            {interpolate(messages.proof.lessons, { done: person.done, total: person.total })}
          </span>
        </span>
      </td>
      {hasPrivacy ? (
        <td data-label={columns.privacy} className="e-num">
          <Day value={person.privacyDoneOn} />
        </td>
      ) : null}
      <td data-label={columns.completed} className="e-num">
        <Day value={person.completedOn} />
      </td>
      <td data-label={columns.certificate}>
        {person.completedOn ? (
          <Link
            className="lr-proof-link"
            to={personCertificateRoute(trackId, person.personId, scope)}
            aria-label={interpolate(messages.proof.certificateOf, { name: person.name })}
          >
            {messages.proof.certificate}
          </Link>
        ) : (
          <span className="e-muted">—</span>
        )}
      </td>
    </tr>
  )
}

export function TrainingProof({
  data,
  initialFilter = 'all',
  initialQuery = '',
}: {
  data: TrackPeople
  initialFilter?: ProofFilter
  initialQuery?: string
}) {
  const [filter, setFilter] = useState<ProofFilter>(initialFilter)
  const [query, setQuery] = useState(initialQuery)
  const { track, people, scope } = data
  const counts = stageCounts(people)
  const rows = filterPeople(people, filter, query)
  const searching = query.trim().length > 0
  const { columns } = messages.proof
  const download = () =>
    downloadText(
      interpolate(messages.proof.csvName, { track: track.id }),
      trainingCsv(people, track.hasPrivacy),
      'text/csv;charset=utf-8',
    )
  return (
    <>
      <PageHeader
        title={`${messages.proof.title} · ${track.title}`}
        actions={
          <>
            <label className="lr-search">
              <MagnifyingGlass aria-hidden="true" />
              <span className="e-visually-hidden">{messages.proof.search}</span>
              <input
                type="search"
                placeholder={messages.proof.search}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </label>
            <Button variant="primary" size="sm" onClick={download} disabled={people.length === 0}>
              <DownloadSimple aria-hidden="true" />
              {messages.proof.csv}
            </Button>
          </>
        }
      />
      <div className="e-body lr-proof-body">
        <Link
          to={scope === 'team' ? '/me/tracks' : `/tracks/${encodeURIComponent(track.id)}`}
          className="lr-proof-back"
        >
          <ArrowLeft aria-hidden="true" />
          {scope === 'team' ? messages.proof.back : track.title}
        </Link>
        {scope === 'team' ? <p className="lr-proof-note">{messages.proof.team}</p> : null}
        <Summary people={people} />
        <FilterTabs
          label={messages.proof.filters.label}
          value={filter}
          onChange={setFilter}
          tabs={filters.map((id) => ({
            id,
            label: messages.proof.filters[id],
            count: id === 'all' ? people.length : counts[id],
          }))}
        />
        <p className="e-visually-hidden" role="status">
          {searching ? plural(rows.length, messages.proof.results) : ''}
        </p>
        {people.length === 0 ? (
          <EmptyState icon={UsersThree} title={messages.proof.emptyFilter} text={messages.proof.help} />
        ) : rows.length === 0 ? (
          <p className="lr-proof-note">
            {searching
              ? interpolate(messages.proof.noMatch, { query: query.trim() })
              : messages.proof.emptyFilter}
          </p>
        ) : (
          <table className="e-tbl lr-proof-table">
            <thead>
              <tr>
                <th scope="col">{columns.person}</th>
                <th scope="col">{columns.lessons}</th>
                {track.hasPrivacy ? (
                  <th scope="col">
                    <span className="lr-proof-th">
                      {columns.privacy}
                      <HelpTip label={messages.proof.privacyHelpLabel} text={messages.proof.privacyHelp} />
                    </span>
                  </th>
                ) : null}
                <th scope="col">{columns.completed}</th>
                <th scope="col">{columns.certificate}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((person) => (
                <Row
                  key={person.personId}
                  trackId={track.id}
                  person={person}
                  hasPrivacy={track.hasPrivacy}
                  scope={scope}
                />
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  )
}

export function TrainingPage({ scope = 'everyone' }: { scope?: TrackPeople['scope'] }) {
  const { trackId = '' } = useParams()
  const load = useMemo(() => loadTrackPeople(trackId, scope), [trackId, scope])
  const resource = useResource(load)
  if (resource.status === 'ready') return <TrainingProof data={resource.data} />
  return (
    <>
      <PageHeader title={messages.proof.title} />
      <div className="e-body">
        <ResourceView
          resource={resource}
          loading={messages.loading}
          shape="detail"
          error={{ title: messages.proof.loadError, ...messages.failure }}
        >
          {() => null}
        </ResourceView>
      </div>
    </>
  )
}
