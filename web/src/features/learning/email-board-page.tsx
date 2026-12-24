import { ArrowLeft, EnvelopeSimple, FishSimple, PencilSimple, Play } from '@phosphor-icons/react'
import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { interpolate, plural } from '../../i18n/format.js'
import { PageHeader } from '../../shell/page-header.js'
import { Button, ButtonLink } from '../../ui/button.js'
import { Checkbox } from '../../ui/checkbox.js'
import { Chip } from '../../ui/chip.js'
import { Dialog } from '../../ui/dialog.js'
import { EmptyState } from '../../ui/empty-state.js'
import { HelpTip } from '../../ui/help-tip.js'
import { ListEmpty } from '../../ui/list-empty.js'
import { ResourceView } from '../../ui/resource-view.js'
import { useReloadable } from '../time/use-reloadable.js'
import {
  changeEmailSettings,
  type EmailEvent,
  type EmailGroup,
  loadTrackEmails,
  reviewEmails,
  type TrackEmailBoard,
} from './email-board-api.js'
import { emailBoardMessages } from './email-board-messages.js'
import { messages } from './messages.js'
import { EmailsPanel, formatMoment } from './track-emails.js'
import './email-board.css'

const t = emailBoardMessages

const editRoute = (trackId: string) => `/tracks/${encodeURIComponent(trackId)}/edit`

export function eventText({ kind, count, email }: EmailEvent): string {
  if (kind in t.history.counts)
    return plural(count ?? 0, t.history.counts[kind as keyof typeof t.history.counts])
  const label = t.history.kinds[kind as keyof typeof t.history.kinds]
  return email ? `${label}: ${email}` : label
}

function Num({
  label,
  value,
  hidden,
  lead = false,
  none,
}: {
  label: string
  value: number | null
  hidden: boolean
  lead?: boolean
  none?: string
}) {
  if (value === null)
    return (
      <td data-label={label} className="eb-num eb-zero">
        {hidden && lead ? t.few.people : null}
        {hidden && !lead ? (
          <>
            <span aria-hidden="true">—</span>
            <span className="e-visually-hidden">{t.few.hidden}</span>
          </>
        ) : null}
        {hidden ? null : (none ?? '—')}
      </td>
    )
  return (
    <td data-label={label} className={value === 0 ? 'e-num eb-num eb-zero' : 'e-num eb-num'}>
      {value}
    </td>
  )
}

function Totals({ totals }: { totals: TrackEmailBoard['totals'] }) {
  const cells = [
    ...(totals.plain
      ? [
          [totals.plain.received, t.totals.received] as const,
          ...(totals.plain.opened === null ? [] : [[totals.plain.opened, t.totals.opened] as const]),
        ]
      : []),
    ...(totals.bait
      ? [
          [totals.bait.received, t.totals.baited] as const,
          [totals.bait.fell, t.totals.fell] as const,
          [totals.bait.reported, t.totals.reported] as const,
        ]
      : []),
  ]
  return (
    <>
      {cells.length > 0 ? (
        <ul className={`eb-totals eb-totals-${cells.length}`} aria-label={t.totals.label}>
          {cells.map(([value, label]) => (
            <li key={label.other}>
              <b className="e-num">{value}</b> {plural(value, label)}
            </li>
          ))}
        </ul>
      ) : null}
      {totals.baitFew ? <p className="lr-proof-note eb-few">{t.totals.few}</p> : null}
    </>
  )
}

function Sequence({ trackId, board }: { trackId: string; board: TrackEmailBoard }) {
  const s = t.sequence
  const baits = board.steps.some((step) => step.type === 'bait')
  const timing = (step: TrackEmailBoard['steps'][number]) => {
    if (!step.ready) return s.notReady[step.type]
    if (step.timing === 'after_lessons') return s.afterLessons
    const { windowDays = 0, gapDays = 0 } = board.emails?.plan ?? {}
    return step.timing === 'first'
      ? interpolate(s.first, { days: windowDays })
      : interpolate(s.next, { days: gapDays })
  }
  return (
    <section aria-labelledby="eb-sequence">
      <div className="eb-head">
        <h2 id="eb-sequence" className="eb-title">
          {s.title}
          <HelpTip label={s.helpLabel} text={baits ? s.baitHelp : s.help} />
        </h2>
        <ButtonLink size="sm" to={editRoute(trackId)}>
          <PencilSimple aria-hidden="true" />
          {s.change}
        </ButtonLink>
      </div>
      {board.steps.length === 0 ? (
        <p className="lr-proof-note">{s.empty}</p>
      ) : (
        <table className="e-tbl lr-proof-table eb-table">
          <thead>
            <tr>
              <th scope="col">{s.email}</th>
              {baits ? <th scope="col">{s.type}</th> : null}
              <th scope="col">{s.when}</th>
              <th scope="col" className="eb-num">
                {s.received}
              </th>
              <th scope="col" className="eb-num">
                {s.opened}
              </th>
              {baits ? (
                <>
                  <th scope="col" className="eb-num">
                    {s.submitted}
                  </th>
                  <th scope="col" className="eb-num">
                    {s.reported}
                  </th>
                </>
              ) : null}
            </tr>
          </thead>
          <tbody>
            {board.steps.map((step, index) => (
              <tr key={step.id}>
                <td>
                  <span className="eb-step">
                    <span className="e-num eb-order">{index + 1}</span>
                    <span className="lr-proof-name">
                      <b>{step.title}</b>
                      <span className="e-muted">{step.detail}</span>
                    </span>
                  </span>
                </td>
                {baits ? <td data-label={s.type}>{s.types[step.type]}</td> : null}
                <td data-label={s.when}>{timing(step)}</td>
                <Num label={s.received} value={step.received} hidden={step.few} lead />
                <Num label={s.opened} value={step.opened} hidden={step.few} none={t.noLink} />
                {baits ? (
                  <>
                    <Num label={s.submitted} value={step.submitted} hidden={step.few} />
                    <Num label={s.reported} value={step.reported} hidden={step.few} />
                  </>
                ) : null}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  )
}

function Baits({ baits }: { baits: TrackEmailBoard['baits'] }) {
  const b = t.baits
  const s = t.sequence
  return (
    <section aria-labelledby="eb-baits">
      <h2 id="eb-baits" className="eb-title">
        {b.title}
      </h2>
      <table className="e-tbl lr-proof-table eb-table">
        <thead>
          <tr>
            <th scope="col">{b.bait}</th>
            <th scope="col">{b.difficulty}</th>
            <th scope="col" className="eb-num">
              {s.received}
            </th>
            <th scope="col" className="eb-num">
              {s.opened}
            </th>
            <th scope="col" className="eb-num">
              {s.submitted}
            </th>
            <th scope="col" className="eb-num">
              {s.reported}
            </th>
            <th scope="col">{b.state}</th>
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
              <td data-label={b.difficulty}>{b.levels[bait.difficulty - 1]}</td>
              <Num label={s.received} value={bait.received} hidden={bait.few} lead />
              <Num label={s.opened} value={bait.opened} hidden={bait.few} />
              <Num label={s.submitted} value={bait.submitted} hidden={bait.few} />
              <Num label={s.reported} value={bait.reported} hidden={bait.few} />
              <td data-label={b.state}>
                <Chip outlined={!bait.ready}>{bait.ready ? b.ready : b.noDomain}</Chip>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}

export function groupWhen({ from, to }: { from: string; to: string }): string {
  const [start, end] = [formatMoment(from), formatMoment(to)]
  if (start === end) return start
  const [day, hour] = end.split(', ')
  return start.startsWith(`${day}, `)
    ? interpolate(t.upcoming.sameDay, { from: start, to: hour ?? '' })
    : interpolate(t.upcoming.range, { from: start, to: end })
}

function Upcoming({
  board,
  busy,
  onReview,
  onRead,
}: {
  board: TrackEmailBoard
  busy: boolean
  onReview: (groupId: string, decision: 'approve' | 'reject') => void
  onRead: (group: EmailGroup) => void
}) {
  const u = t.upcoming
  const { groups, pending } = board.upcoming
  const first = groups.find((group) => group.review === 'pending')?.id
  return (
    <section aria-labelledby="eb-upcoming">
      <h2 id="eb-upcoming" className="eb-title">
        {u.title}
        {pending > 0 ? <Chip>{plural(pending, u.waiting)}</Chip> : null}
      </h2>
      {groups.length === 0 ? (
        <ListEmpty
          title={board.settings.allPaused || board.emails?.status === 'paused' ? u.emptyPaused : u.empty}
        />
      ) : (
        <table className="e-tbl lr-proof-table eb-table">
          <thead>
            <tr>
              <th scope="col">{u.email}</th>
              <th scope="col">{u.when}</th>
              <th scope="col" className="eb-num">
                {u.people}
              </th>
              <th scope="col">{u.decision}</th>
            </tr>
          </thead>
          <tbody>
            {groups.map((group) => {
              const names = { email: group.scenario ?? group.title, when: groupWhen(group) }
              return (
                <tr key={group.id}>
                  <td>
                    <span className="lr-proof-name">
                      <button type="button" className="eb-open" onClick={() => onRead(group)}>
                        {group.title}
                      </button>
                      {group.scenario ? <span className="e-muted">{group.scenario}</span> : null}
                    </span>
                  </td>
                  <td data-label={u.when} className="e-num">
                    {names.when}
                  </td>
                  <td data-label={u.people} className="e-num eb-num">
                    {group.count}
                  </td>
                  <td data-label={u.decision}>
                    {group.review === 'pending' ? (
                      <span className="eb-decision">
                        <Button
                          size="sm"
                          variant={group.id === first ? 'primary' : 'default'}
                          disabled={busy}
                          aria-label={interpolate(u.approveLabel, names)}
                          onClick={() => onReview(group.id, 'approve')}
                        >
                          {u.approve}
                        </Button>
                        <Button
                          size="sm"
                          disabled={busy}
                          aria-label={interpolate(u.rejectLabel, names)}
                          onClick={() => onReview(group.id, 'reject')}
                        >
                          {u.reject}
                        </Button>
                      </span>
                    ) : (
                      <span className="e-muted">{group.review ? u.approved : u.alone}</span>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}
    </section>
  )
}

export function Letter({ group: { type, preview } }: { group: EmailGroup }) {
  const r = t.reading
  if (!preview) return <p className="lr-proof-note">{r.none}</p>
  return (
    <>
      {type === 'bait' ? (
        <p className="eb-bait-note">
          <FishSimple aria-hidden="true" />
          {r.bait}
        </p>
      ) : null}
      <dl className="eb-letter-head">
        <dt>{r.from}</dt>
        <dd>{preview.from}</dd>
        <dt>{r.subject}</dt>
        <dd>{preview.subject}</dd>
      </dl>
      <p className="eb-letter">{preview.text}</p>
    </>
  )
}

function History({ events }: { events: TrackEmailBoard['history'] }) {
  const h = t.history
  return (
    <section aria-labelledby="eb-history">
      <h2 id="eb-history" className="eb-title">
        {h.title}
      </h2>
      {events.length === 0 ? (
        <p className="lr-proof-note">{h.empty}</p>
      ) : (
        <table className="e-tbl lr-proof-table eb-table">
          <thead>
            <tr>
              <th scope="col">{h.what}</th>
              <th scope="col">{h.who}</th>
              <th scope="col">{h.when}</th>
            </tr>
          </thead>
          <tbody>
            {events.map((event) => (
              <tr key={event.id}>
                <td>{eventText(event)}</td>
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

export function EmailBoardView({
  trackId,
  board,
  onChanged,
}: {
  trackId: string
  board: TrackEmailBoard
  onChanged: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const [reading, setReading] = useState<EmailGroup | null>(null)
  const run = async (action: () => Promise<unknown>) => {
    setBusy(true)
    setFailed(false)
    try {
      await action()
      onChanged()
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }
  const past = board.baits.length > 0 || board.totals.plain !== null
  if (board.steps.length === 0 && !past)
    return (
      <EmptyState
        icon={EnvelopeSimple}
        title={t.none.title}
        text={t.none.text}
        action={<ButtonLink to={editRoute(trackId)}>{t.none.edit}</ButtonLink>}
      />
    )
  const upcoming = (
    <Upcoming
      board={board}
      busy={busy}
      onReview={(groupId, decision) => void run(() => reviewEmails(trackId, groupId, decision))}
      onRead={setReading}
    />
  )
  const waiting = board.upcoming.pending > 0
  return (
    <>
      {board.settings.allPaused ? (
        <section className="eb-state">
          <p className="lr-proof-note eb-state-text">{t.allPaused.text}</p>
          <Button
            disabled={busy}
            onClick={() => void run(() => changeEmailSettings(trackId, { allPaused: false }))}
          >
            <Play aria-hidden="true" />
            {t.allPaused.resume}
          </Button>
        </section>
      ) : null}
      {board.emails ? (
        <EmailsPanel
          trackId={trackId}
          emails={board.emails}
          sending={board.sending}
          afterLessons={board.hasLessons}
          onChanged={onChanged}
        >
          <span className="eb-review">
            <Checkbox
              checked={board.settings.review}
              disabled={busy}
              onChange={(review) => void run(() => changeEmailSettings(trackId, { review }))}
            >
              {t.review.label}
            </Checkbox>
            <HelpTip label={t.review.helpLabel} text={t.review.help} />
          </span>
          {board.settings.allPaused ? null : (
            <span className="eb-review">
              <Checkbox
                checked={false}
                disabled={busy}
                onChange={() => void run(() => changeEmailSettings(trackId, { allPaused: true }))}
              >
                {t.allPaused.label}
              </Checkbox>
              <HelpTip label={t.allPaused.helpLabel} text={t.allPaused.help} />
            </span>
          )}
        </EmailsPanel>
      ) : null}
      {failed ? (
        <p className="ph-error" role="alert">
          {t.failed}
        </p>
      ) : null}
      {waiting ? upcoming : null}
      <Totals totals={board.totals} />
      <Sequence trackId={trackId} board={board} />
      {waiting ? null : upcoming}
      {board.baits.length > 0 ? <Baits baits={board.baits} /> : null}
      <History events={board.history} />
      <Dialog open={reading !== null} title={reading?.title ?? ''} onClose={() => setReading(null)}>
        {reading ? <Letter group={reading} /> : null}
      </Dialog>
    </>
  )
}

export function EmailBoardPage() {
  const { trackId = '' } = useParams()
  const { resource, reload } = useReloadable(() => loadTrackEmails(trackId))
  return (
    <>
      <PageHeader
        title={resource.status === 'ready' ? interpolate(t.titleOf, { track: resource.data.title }) : t.title}
      />
      <div className="e-body lr-proof-body eb-body">
        <Link to={`/tracks/${encodeURIComponent(trackId)}`} className="lr-proof-back">
          <ArrowLeft aria-hidden="true" />
          {t.back}
        </Link>
        <ResourceView
          resource={resource}
          loading={messages.loading}
          shape="table"
          error={{ title: t.loadError, ...messages.failure }}
        >
          {(board) => <EmailBoardView trackId={trackId} board={board} onChanged={reload} />}
        </ResourceView>
      </div>
    </>
  )
}
