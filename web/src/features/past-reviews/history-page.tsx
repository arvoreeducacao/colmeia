import { ClockCounterClockwise } from '@phosphor-icons/react'
import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { formatCalendarDate, interpolate, plural } from '../../i18n/format.js'
import { useSession } from '../../session/session-context.js'
import { byNumber, byText, DataTable, dataColumns } from '../../ui/data-table.js'
import { EmptyState } from '../../ui/empty-state.js'
import { FilterBar } from '../../ui/filter-bar.js'
import { FilterTabs } from '../../ui/filter-tabs.js'
import { ListEmpty } from '../../ui/list-empty.js'
import { matches } from '../../ui/listbox.js'
import { ModelHead } from '../../ui/model-head.js'
import { ResourceView } from '../../ui/resource-view.js'
import { SearchField } from '../../ui/search-field.js'
import { Select } from '../../ui/select.js'
import type { PastArea, PastFeedback, PastOverview, PastReview, PastSurvey } from './api.js'
import { messages } from './messages.js'
import { areas, formatRange, isEmpty, PastHeader, reviewState, useOverview, withYears } from './parts.js'

const c = messages.columns
const f = messages.filters
const everything = ''

const reviewWhen = (review: PastReview) => review.cycle.endsOn ?? review.cycle.startsOn ?? ''

function reviewColumns(area: PastArea) {
  const column = dataColumns<PastReview>()
  const link = (row: PastReview, text: string) => (
    <Link className="pr-link" to={`${areas[area].path}/reviews/${row.id}`}>
      {text}
    </Link>
  )
  if (area === 'mine')
    return column.columns([
      column.accessor(reviewWhen, {
        id: 'cycle',
        header: c.cycle,
        sortFn: byText,
        meta: { label: c.cycle },
        cell: ({ row }) => link(row.original, row.original.cycle.name),
      }),
    ])
  return column.columns([
    column.accessor((row) => row.person.name, {
      id: 'person',
      header: c.person,
      sortFn: byText,
      meta: { label: c.person },
      cell: ({ row }) => link(row.original, row.original.person.name),
    }),
    column.accessor(reviewWhen, {
      id: 'cycle',
      header: c.cycle,
      sortFn: byText,
      meta: { label: c.cycle },
      cell: ({ row }) => <span className="e-muted">{row.original.cycle.name}</span>,
    }),
    column.accessor(reviewState, {
      id: 'state',
      header: c.state,
      sortFn: byText,
      meta: { label: c.state },
      cell: ({ row }) => <span className="e-muted">{reviewState(row.original)}</span>,
    }),
  ])
}

export function ReviewsTab({ reviews, area }: { reviews: PastReview[]; area: PastArea }) {
  const [query, setQuery] = useState('')
  const [cycle, setCycle] = useState(everything)
  const onlyOwn = area === 'mine'
  const columns = useMemo(() => reviewColumns(area), [area])
  const cycles = useMemo(
    () =>
      [...new Map(reviews.map((review) => [review.cycle.id, review])).values()]
        .sort((a, b) => reviewWhen(b).localeCompare(reviewWhen(a)))
        .map((review) => ({ value: String(review.cycle.id), label: review.cycle.name })),
    [reviews],
  )
  const rows = useMemo(
    () =>
      reviews.filter(
        (review) =>
          (!cycle || String(review.cycle.id) === cycle) && (onlyOwn || matches(review.person.name, query)),
      ),
    [reviews, cycle, query, onlyOwn],
  )
  const clear = () => {
    setQuery('')
    setCycle(everything)
  }
  return (
    <>
      {onlyOwn ? null : (
        <FilterBar
          label={f.reviews}
          count={plural(rows.length, messages.count.reviews)}
          filtering={Boolean(query || cycle)}
          onClear={clear}
        >
          <SearchField label={f.person} value={query} onChange={setQuery} />
          <Select
            aria-label={f.cycle}
            size="sm"
            options={[{ value: everything, label: f.allCycles }, ...cycles]}
            value={cycle}
            onChange={setCycle}
          />
        </FilterBar>
      )}
      {rows.length ? (
        <DataTable
          className="pr-table"
          columns={columns}
          rows={rows}
          rowId={(row) => String(row.id)}
          initialSorting={[{ id: 'cycle', desc: true }]}
          pageSize={50}
        />
      ) : (
        <ListEmpty title={messages.empty.noMatch} onClear={clear} />
      )}
    </>
  )
}

const giverName = (feedback: PastFeedback) => feedback.giver?.name ?? messages.anonymous

export const ownFeedbackTitle = (feedback: PastFeedback, personId: string) =>
  feedback.receiver.id === personId
    ? interpolate(messages.feedback.received, { name: giverName(feedback) })
    : interpolate(messages.feedback.given, { name: feedback.receiver.name })

function feedbackColumns(area: PastArea, readerId: string) {
  const column = dataColumns<PastFeedback>()
  const name = (row: PastFeedback, text: string) =>
    row.hasText ? (
      <Link className="pr-link" to={`${areas[area].path}/feedbacks/${row.id}`}>
        {text}
      </Link>
    ) : (
      <b className="pr-name">{text}</b>
    )
  const kindAndDate = column.columns([
    column.accessor((row) => messages.kind[row.kind], {
      id: 'kind',
      header: c.kind,
      sortFn: byText,
      meta: { label: c.kind },
      cell: ({ row }) => <span className="e-muted">{messages.kind[row.original.kind]}</span>,
    }),
    column.accessor((row) => row.givenOn, {
      id: 'when',
      header: c.when,
      sortFn: byText,
      meta: { label: c.when },
      cell: ({ row }) => <span className="e-muted">{formatCalendarDate(row.original.givenOn, 'long')}</span>,
    }),
  ])
  if (area === 'mine')
    return column.columns([
      column.accessor((row) => ownFeedbackTitle(row, readerId), {
        id: 'feedback',
        header: c.feedback,
        sortFn: byText,
        meta: { label: c.feedback },
        cell: ({ row }) => name(row.original, ownFeedbackTitle(row.original, readerId)),
      }),
      ...kindAndDate,
    ])
  return column.columns([
    column.accessor((row) => row.receiver.name, {
      id: 'to',
      header: c.to,
      sortFn: byText,
      meta: { label: c.to },
      cell: ({ row }) => name(row.original, row.original.receiver.name),
    }),
    column.accessor(giverName, {
      id: 'from',
      header: c.from,
      sortFn: byText,
      meta: { label: c.from },
      cell: ({ row }) => giverName(row.original),
    }),
    ...kindAndDate,
  ])
}

export function FeedbacksTab({
  feedbacks,
  area,
  readerId,
}: {
  feedbacks: PastFeedback[]
  area: PastArea
  readerId: string
}) {
  const [query, setQuery] = useState('')
  const [kind, setKind] = useState(everything)
  const columns = useMemo(() => feedbackColumns(area, readerId), [area, readerId])
  const rows = useMemo(
    () =>
      feedbacks.filter(
        (feedback) =>
          (!kind || feedback.kind === kind) &&
          matches(`${giverName(feedback)} ${feedback.receiver.name}`, query),
      ),
    [feedbacks, kind, query],
  )
  const kinds = [...new Set(feedbacks.map((feedback) => feedback.kind))]
  const clear = () => {
    setQuery('')
    setKind(everything)
  }
  return (
    <>
      <FilterBar
        label={f.feedbacks}
        count={plural(rows.length, messages.count.feedbacks)}
        filtering={Boolean(query || kind)}
        onClear={clear}
      >
        {area === 'mine' ? null : <SearchField label={f.person} value={query} onChange={setQuery} />}
        <Select
          aria-label={f.kind}
          size="sm"
          options={[
            { value: everything, label: f.allKinds },
            ...kinds.map((value) => ({ value: value as string, label: messages.kind[value] })),
          ]}
          value={kind}
          onChange={setKind}
        />
      </FilterBar>
      {rows.length ? (
        <DataTable
          className="pr-table"
          columns={columns}
          rows={rows}
          rowId={(row) => String(row.id)}
          initialSorting={[{ id: 'when', desc: true }]}
          pageSize={50}
        />
      ) : (
        <ListEmpty title={messages.empty.noMatch} onClear={clear} />
      )}
    </>
  )
}

function surveyColumns() {
  const column = dataColumns<PastSurvey>()
  return column.columns([
    column.accessor((row) => row.name, {
      id: 'survey',
      header: c.survey,
      sortFn: byText,
      meta: { label: c.survey },
      cell: ({ row }) => (
        <Link className="pr-link" to={`${areas.all.path}/surveys/${row.original.id}`}>
          {row.original.name}
        </Link>
      ),
    }),
    column.accessor((row) => row.endsOn ?? row.startsOn ?? '', {
      id: 'when',
      header: c.when,
      sortFn: byText,
      meta: { label: c.when },
      cell: ({ row }) => (
        <span className="e-muted">{formatRange(row.original.startsOn, row.original.endsOn)}</span>
      ),
    }),
    column.accessor((row) => row.answered, {
      id: 'answered',
      header: c.answered,
      sortFn: byNumber,
      meta: { label: c.answered, numeric: true },
      cell: ({ row }) => row.original.answered.toLocaleString('pt-BR'),
    }),
  ])
}

export function SurveysTab({ surveys }: { surveys: PastSurvey[] }) {
  const columns = useMemo(() => surveyColumns(), [])
  return (
    <DataTable
      className="pr-table"
      columns={columns}
      rows={surveys}
      rowId={(row) => String(row.id)}
      initialSorting={[{ id: 'when', desc: true }]}
    />
  )
}

export const tabsOf = (data: PastOverview) =>
  (['reviews', 'feedbacks', 'surveys'] as const)
    .map((id) => ({ id, label: messages.tabs[id], count: data[id]?.length ?? 0 }))
    .filter((tab) => tab.count > 0)

function summaryOf(data: PastOverview): string {
  if (data.reviews.length)
    return withYears(
      plural(data.reviews.length, messages.count.reviews),
      data.reviews.map((review) => review.cycle.endsOn ?? review.cycle.startsOn),
    )
  return withYears(
    plural(data.feedbacks.length, messages.count.feedbacks),
    data.feedbacks.map((feedback) => feedback.givenOn),
  )
}

function Tabs({ data, area }: { data: PastOverview; area: PastArea }) {
  const readerId = useSession().person.id
  const [params, setParams] = useSearchParams()
  const tabs = tabsOf(data)
  const tab = tabs.find(({ id }) => id === params.get('tab'))?.id ?? tabs[0]?.id ?? 'reviews'
  return (
    <div className="pr-list">
      <FilterTabs
        label={messages.tabs.label}
        tabs={tabs}
        value={tab}
        onChange={(next) => setParams({ tab: next }, { replace: true })}
      />
      {tab === 'reviews' ? <ReviewsTab reviews={data.reviews} area={area} /> : null}
      {tab === 'feedbacks' ? (
        <FeedbacksTab feedbacks={data.feedbacks} area={area} readerId={readerId} />
      ) : null}
      {tab === 'surveys' ? <SurveysTab surveys={data.surveys ?? []} /> : null}
    </div>
  )
}

export function PastReviewsPage({ area }: { area: PastArea }) {
  const resource = useOverview(area)
  const data = resource.status === 'ready' ? resource.data : null
  return (
    <>
      <PastHeader area={area} />
      <div className="e-body">
        <ModelHead
          title={messages.title}
          pending={resource.status === 'loading'}
          summary={data && !isEmpty(data) ? summaryOf(data) : undefined}
        />
        <ResourceView
          resource={resource}
          loading={messages.loading}
          shape="table"
          tabs
          filters
          columns={3}
          rows={8}
          error={messages.error}
        >
          {(ready) =>
            isEmpty(ready) ? (
              <EmptyState icon={ClockCounterClockwise} {...messages.empty[area]} />
            ) : (
              <Tabs data={ready} area={area} />
            )
          }
        </ResourceView>
      </div>
    </>
  )
}
