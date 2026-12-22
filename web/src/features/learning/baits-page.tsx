import { ArrowLeft, Pause, Play } from '@phosphor-icons/react'
import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { useResource } from '../../api/use-resource.js'
import { interpolate, plural } from '../../i18n/format.js'
import { PageHeader } from '../../shell/page-header.js'
import { Button } from '../../ui/button.js'
import { Checkbox } from '../../ui/checkbox.js'
import { Chip } from '../../ui/chip.js'
import { HelpTip } from '../../ui/help-tip.js'
import { ResourceView } from '../../ui/resource-view.js'
import { type BaitEvent, type BaitsBoard, changeBaits, loadBaits, reviewBait } from './baits-api.js'
import { baitsMessages } from './baits-messages.js'
import { messages } from './messages.js'
import { formatMoment } from './track-emails.js'
import './baits.css'

const t = baitsMessages

export function stateText({ settings, sending }: BaitsBoard): string {
  if (settings.paused) return t.state.pausedText
  if (!sending.enabled) return t.state.off
  return sending.testOnly ? t.state.testOnly : t.state.live
}

export function eventText({ kind, count, scenario }: BaitEvent): string {
  if (kind in t.history.counts)
    return plural(count ?? 0, t.history.counts[kind as keyof typeof t.history.counts])
  const label = t.history.kinds[kind as keyof typeof t.history.kinds]
  return scenario ? `${label}: ${scenario}` : label
}

function Num({ label, value, few = false }: { label: string; value: number | null; few?: boolean }) {
  if (value === null)
    return (
      <td data-label={label} className="bt-num bt-zero">
        {few ? (
          t.few.people
        ) : (
          <>
            <span aria-hidden="true">—</span>
            <span className="e-visually-hidden">{t.few.hidden}</span>
          </>
        )}
      </td>
    )
  return (
    <td data-label={label} className={value === 0 ? 'e-num bt-num bt-zero' : 'e-num bt-num'}>
      {value}
    </td>
  )
}

function Totals({ people }: { people: BaitsBoard['people'] }) {
  if (!people) return <p className="lr-proof-note bt-few">{t.few.totals}</p>
  return (
    <ul className="bt-totals" aria-label={t.totals.label}>
      {(['received', 'fell', 'reported'] as const).map((key) => (
        <li key={key}>
          <b className="e-num">{people[key]}</b> {plural(people[key], t.totals[key])}
        </li>
      ))}
    </ul>
  )
}

function Baits({ baits }: { baits: BaitsBoard['baits'] }) {
  const c = t.baits
  return (
    <section aria-labelledby="bt-baits">
      <h2 id="bt-baits" className="bt-title">
        {c.title}
        <HelpTip label={c.helpLabel} text={c.help} />
      </h2>
      <table className="e-tbl lr-proof-table bt-table">
        <thead>
          <tr>
            <th scope="col">{c.bait}</th>
            <th scope="col">{c.difficulty}</th>
            <th scope="col" className="bt-num">
              {c.received}
            </th>
            <th scope="col" className="bt-num">
              {c.opened}
            </th>
            <th scope="col" className="bt-num">
              {c.submitted}
            </th>
            <th scope="col" className="bt-num">
              {c.reported}
            </th>
            <th scope="col">{c.state}</th>
          </tr>
        </thead>
        <tbody>
          {baits.map((bait) => (
            <tr key={bait.key}>
              <td>
                <span className="lr-proof-name">
                  <b>{bait.label}</b>
                  <span className="e-muted">{bait.fromAddress}</span>
                </span>
              </td>
              <td data-label={c.difficulty}>{c.levels[bait.difficulty - 1]}</td>
              <Num label={c.received} value={bait.received} few />
              <Num label={c.opened} value={bait.opened} />
              <Num label={c.submitted} value={bait.submitted} />
              <Num label={c.reported} value={bait.reported} />
              <td data-label={c.state}>
                <Chip outlined={!bait.ready}>{bait.ready ? c.ready : c.noDomain}</Chip>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}

function Upcoming({
  board,
  busy,
  onReview,
}: {
  board: BaitsBoard
  busy: boolean
  onReview: (sendId: string, decision: 'approve' | 'reject') => void
}) {
  const u = t.upcoming
  const { sends, pending, total } = board.upcoming
  return (
    <section aria-labelledby="bt-upcoming">
      <h2 id="bt-upcoming" className="bt-title">
        {u.title}
        {pending > 0 ? <Chip>{plural(pending, u.waiting)}</Chip> : null}
      </h2>
      {sends.length === 0 ? (
        <p className="lr-proof-note">{board.settings.paused ? u.emptyPaused : u.empty}</p>
      ) : (
        <table className="e-tbl lr-proof-table bt-table">
          <thead>
            <tr>
              <th scope="col">{u.bait}</th>
              <th scope="col">{u.track}</th>
              <th scope="col">{u.when}</th>
              <th scope="col">{u.decision}</th>
            </tr>
          </thead>
          <tbody>
            {sends.map((send) => {
              const names = { bait: send.scenario, date: formatMoment(send.scheduledFor) }
              return (
                <tr key={send.id}>
                  <td>
                    <b className="bt-name">{send.scenario}</b>
                  </td>
                  <td data-label={u.track}>{send.track}</td>
                  <td data-label={u.when} className="e-num">
                    {names.date}
                  </td>
                  <td data-label={u.decision}>
                    {send.review === 'pending' ? (
                      <span className="bt-decision">
                        <Button
                          variant="primary"
                          size="sm"
                          disabled={busy}
                          aria-label={interpolate(u.approveLabel, names)}
                          onClick={() => onReview(send.id, 'approve')}
                        >
                          {u.approve}
                        </Button>
                        <Button
                          size="sm"
                          disabled={busy}
                          aria-label={interpolate(u.rejectLabel, names)}
                          onClick={() => onReview(send.id, 'reject')}
                        >
                          {u.reject}
                        </Button>
                      </span>
                    ) : (
                      <span className="e-muted">{send.review ? u.approved : u.alone}</span>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}
      {total > sends.length ? (
        <p className="lr-proof-note bt-more">{interpolate(u.more, { shown: sends.length, total })}</p>
      ) : null}
    </section>
  )
}

function History({ events }: { events: BaitsBoard['history'] }) {
  const h = t.history
  return (
    <section aria-labelledby="bt-history">
      <h2 id="bt-history" className="bt-title">
        {h.title}
      </h2>
      {events.length === 0 ? (
        <p className="lr-proof-note">{h.empty}</p>
      ) : (
        <table className="e-tbl lr-proof-table bt-table">
          <thead>
            <tr>
              <th scope="col">{h.what}</th>
              <th scope="col">{h.track}</th>
              <th scope="col">{h.who}</th>
              <th scope="col">{h.when}</th>
            </tr>
          </thead>
          <tbody>
            {events.map((event) => (
              <tr key={event.id}>
                <td>{eventText(event)}</td>
                <td data-label={h.track}>{event.track ?? '—'}</td>
                <td data-label={h.who}>{event.actor ?? <span className="e-muted">{h.system}</span>}</td>
                <td data-label={h.when} className="e-num">
                  {formatMoment(event.at)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  )
}

export function BaitsView({ initial }: { initial: BaitsBoard }) {
  const [board, setBoard] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const run = async (action: () => Promise<BaitsBoard>) => {
    setBusy(true)
    setFailed(false)
    try {
      setBoard(await action())
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }
  const { paused, review } = board.settings
  return (
    <>
      <section className="bt-state" aria-labelledby="bt-state">
        <div className="bt-state-text">
          <h2 id="bt-state" className="bt-title">
            {paused ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}
            {paused ? t.state.paused : t.state.on}
          </h2>
          <p className="lr-proof-note">{stateText(board)}</p>
        </div>
        <div className="bt-state-actions">
          <span className="bt-review">
            <Checkbox
              checked={review}
              disabled={busy}
              onChange={(next) => void run(() => changeBaits({ review: next }))}
            >
              {t.state.review}
            </Checkbox>
            <HelpTip label={t.state.reviewLabel} text={t.state.reviewHelp} />
          </span>
          <Button
            variant={paused ? 'primary' : 'default'}
            disabled={busy}
            onClick={() => void run(() => changeBaits({ paused: !paused }))}
          >
            {paused ? <Play aria-hidden="true" /> : <Pause aria-hidden="true" />}
            {paused ? t.state.resume : t.state.pause}
          </Button>
        </div>
      </section>
      {failed ? (
        <p className="ph-error" role="alert">
          {t.failed}
        </p>
      ) : null}
      <Totals people={board.people} />
      <Baits baits={board.baits} />
      <Upcoming
        board={board}
        busy={busy}
        onReview={(sendId, decision) => void run(() => reviewBait(sendId, decision))}
      />
      <History events={board.history} />
    </>
  )
}

export function BaitsPage() {
  const { trackId = '' } = useParams()
  const resource = useResource(loadBaits)
  return (
    <>
      <PageHeader title={t.title} />
      <div className="e-body lr-proof-body bt-body">
        <Link to={`/tracks/${encodeURIComponent(trackId)}`} className="lr-proof-back">
          <ArrowLeft aria-hidden="true" />
          {t.back}
        </Link>
        <p className="lr-proof-note">{t.summary}</p>
        <ResourceView
          resource={resource}
          loading={messages.loading}
          shape="list"
          error={{ title: t.loadError, ...messages.failure }}
        >
          {(board) => <BaitsView initial={board} />}
        </ResourceView>
      </div>
    </>
  )
}
