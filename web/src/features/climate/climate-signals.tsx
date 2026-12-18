import { useEffect, useRef, useState } from 'react'
import { useResource } from '../../api/use-resource.js'
import { formatCalendarDate, interpolate, plural } from '../../i18n/format.js'
import { AiMark } from '../../ui/ai.js'
import { useAutoGrow } from '../../ui/auto-grow.js'
import { Button, ButtonLink } from '../../ui/button.js'
import { HelpTip } from '../../ui/help-tip.js'
import { ResourceView } from '../../ui/resource-view.js'
import { type Status, StatusDot } from '../../ui/status-dot.js'
import {
  type ClimateSignals,
  decideGroup,
  type GroupMove,
  type GroupReading,
  loadSignals,
  type Signal,
} from './signals-api.js'
import { signalsMessages as t } from './signals-messages.js'

export const LEAVE_MS = 300
export const UNDO_MS = 5000

const decimal = (value: number) => value.toFixed(1).replace('.', ',')

const timeFormat = new Intl.DateTimeFormat('pt-BR', {
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'America/Sao_Paulo',
})

const directionDot: Record<GroupReading['direction'], Status> = {
  worse: 'warn',
  better: 'ok',
  steady: 'idle',
}

export function signalLine(signal: Signal): string {
  const values = {
    topic: signal.topic,
    current: decimal(signal.current),
    previous: signal.previous === null ? '' : decimal(signal.previous),
  }
  if (signal.source === 'checkin')
    return interpolate(signal.previous === null ? t.signal.checkinNew : t.signal.checkin, values)
  if (signal.source === 'conversations')
    return interpolate(signal.previous === null ? t.signal.conversationsNew : t.signal.conversations, values)
  if (signal.source === 'slack')
    return interpolate(signal.previous === null ? t.signal.slackNew : t.signal.slack, values)
  return interpolate(signal.previous === null ? t.signal.surveyCompany : t.signal.survey, values)
}

export function decidedLine(group: GroupReading): string {
  const leader = group.leader?.name ?? ''
  const time = group.decidedAt ? timeFormat.format(new Date(group.decidedAt)) : ''
  return interpolate(group.sent ? t.sent : t.notSent, { leader, time })
}

type Phase = 'shown' | 'leaving' | 'undo' | 'gone'
type Row = { group: GroupReading; phase: Phase; fresh: boolean }

export const firstProposed = (rows: readonly Row[]) =>
  rows.find((row) => row.phase === 'shown' && row.group.status === 'proposed')?.group.id ?? null

export function sourcesLine(sources: ClimateSignals['sources']): string {
  const names = sources.filter((item) => item.connected).map((item) => t.sources[item.source])
  if (names.length === 0) return t.sources.none
  const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} e ${names.at(-1)}`
  return interpolate(t.sources.based, { list: list ?? '' })
}

export function helpText(sources: ClimateSignals['sources']): string {
  const missing = sources.filter((item) => !item.connected).map((item) => t.sources[item.source])
  if (missing.length === 0) return t.help
  const list = missing.length === 1 ? missing[0] : `${missing.slice(0, -1).join(', ')} e ${missing.at(-1)}`
  const sentence = interpolate(missing.length === 1 ? t.sources.missingOne : t.sources.missing, {
    list: list ?? '',
  })
  return `${t.help} ${sentence.charAt(0).toUpperCase()}${sentence.slice(1)}`
}

function Message({
  group,
  value,
  edited,
  onChange,
}: {
  group: GroupReading
  value: string
  edited: boolean
  onChange: (value: string) => void
}) {
  const ref = useAutoGrow(value)
  return (
    <>
      <textarea
        ref={ref}
        className={edited ? 'cs-message' : 'cs-message is-ai'}
        aria-label={interpolate(t.messageLabel, { leader: group.leader?.name ?? '' })}
        value={value}
        rows={2}
        onChange={(event) => onChange(event.target.value)}
      />
      {edited ? null : (
        <span className="cs-written">
          <AiMark />
          {t.tag}
        </span>
      )}
    </>
  )
}

function Proposal({
  group,
  primary,
  busy,
  error,
  onApprove,
  onDismiss,
}: {
  group: GroupReading
  primary: boolean
  busy: boolean
  error: boolean
  onApprove: (message: string | undefined) => void
  onDismiss: () => void
}) {
  const [open, setOpen] = useState(primary)
  const [text, setText] = useState(group.message ?? '')
  const edited = text !== (group.message ?? '')
  return (
    <div className="cs-proposal">
      <p className="cs-nudge">
        <AiMark />
        {interpolate(t.nudge, { leader: group.leader?.name ?? '' })}
      </p>
      <button
        type="button"
        className="cs-link"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        {open ? t.hideMessage : t.showMessage}
      </button>
      {open ? <Message group={group} value={text} edited={edited} onChange={setText} /> : null}
      {error ? (
        <p className="e-field-error" role="alert">
          {t.failed}
        </p>
      ) : null}
      <div className="cs-actions">
        <Button
          variant={primary ? 'primary' : 'default'}
          size="sm"
          disabled={busy}
          onClick={() => onApprove(edited && text.trim() ? text : undefined)}
        >
          {busy ? t.working : t.approve}
        </Button>
        <Button variant="quiet" size="sm" disabled={busy} onClick={onDismiss}>
          {t.dismiss}
        </Button>
      </div>
    </div>
  )
}

function GroupRow({
  row,
  primary,
  busy,
  error,
  onMove,
}: {
  row: Row
  primary: boolean
  busy: boolean
  error: boolean
  onMove: (move: GroupMove, message?: string) => void
}) {
  const { group, phase } = row
  if (phase === 'gone') return null
  if (phase === 'undo')
    return (
      <li className="cs-group is-quiet">
        <p className="cs-line" role="status">
          {t.dismissed}
          <button type="button" className="cs-link" disabled={busy} onClick={() => onMove('undo')}>
            {t.undo}
          </button>
        </p>
      </li>
    )
  const name = group.teamName ?? t.company
  return (
    <li className={`cs-group${phase === 'leaving' ? ' is-leaving' : ''}`}>
      <StatusDot status={directionDot[group.direction]} />
      <div className="cs-body">
        <p className="cs-head">
          <b>{name}</b>
          <span className="cs-meta">
            {t.direction[group.direction]} · {plural(group.people, t.people)}
          </span>
        </p>
        <p className="cs-summary">{group.summary}</p>
        {group.themes.length > 0 ? (
          <ul className="cs-themes">
            {group.themes.map((theme) => (
              <li key={theme} className="e-chip">
                {theme}
              </li>
            ))}
          </ul>
        ) : null}
        <ul className="cs-signals">
          {group.signals.map((signal) => (
            <li key={`${signal.source}-${signal.topic}`}>{signalLine(signal)}</li>
          ))}
        </ul>
        {group.status === 'approved' ? (
          <p className={`cs-line${row.fresh ? ' e-fresh' : ''}`} role="status">
            {decidedLine(group)}
          </p>
        ) : group.status === 'proposed' ? (
          <Proposal
            group={group}
            primary={primary}
            busy={busy}
            error={error}
            onApprove={(message) => onMove('approve', message)}
            onDismiss={() => onMove('dismiss')}
          />
        ) : (
          <p className="cs-action">{interpolate(t.suggestion, { action: group.action })}</p>
        )}
      </div>
    </li>
  )
}

export function GroupList({ groups }: { groups: readonly GroupReading[] }) {
  const [rows, setRows] = useState<Row[]>(() =>
    groups.map((group) => ({ group, phase: group.status === 'dismissed' ? 'gone' : 'shown', fresh: false })),
  )
  const [busy, setBusy] = useState<string | null>(null)
  const [failed, setFailed] = useState<string | null>(null)
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>())
  useEffect(() => {
    const pending = timers.current
    return () => {
      for (const timer of pending.values()) clearTimeout(timer)
    }
  }, [])
  const patch = (id: string, change: Partial<Row>) =>
    setRows((current) => current.map((row) => (row.group.id === id ? { ...row, ...change } : row)))
  const later = (id: string, ms: number, run: () => void) => {
    const previous = timers.current.get(id)
    if (previous) clearTimeout(previous)
    timers.current.set(id, setTimeout(run, ms))
  }
  const move = async (id: string, kind: GroupMove, message?: string) => {
    setBusy(id)
    setFailed(null)
    try {
      const group = await decideGroup(id, kind, message)
      if (kind === 'approve') patch(id, { group, fresh: true })
      else if (kind === 'dismiss') {
        patch(id, { group, phase: 'leaving' })
        later(id, LEAVE_MS, () => {
          patch(id, { phase: 'undo' })
          later(id, UNDO_MS, () => patch(id, { phase: 'gone' }))
        })
      } else {
        const timer = timers.current.get(id)
        if (timer) clearTimeout(timer)
        patch(id, { group, phase: 'shown' })
      }
    } catch {
      setFailed(id)
    } finally {
      setBusy(null)
    }
  }
  const primary = firstProposed(rows)
  return (
    <ul className="cs-groups">
      {rows.map((row) => (
        <GroupRow
          key={row.group.id}
          row={row}
          primary={row.group.id === primary}
          busy={busy === row.group.id}
          error={failed === row.group.id}
          onMove={(kind, message) => void move(row.group.id, kind, message)}
        />
      ))}
    </ul>
  )
}

export function SignalsView({ data }: { data: ClimateSignals }) {
  return (
    <section className="cs-card" aria-labelledby="cs-title">
      <header className="cs-card-head">
        <h2 className="cs-title" id="cs-title">
          <AiMark />
          {t.title}
          <HelpTip label={t.title} text={helpText(data.sources)} />
        </h2>
      </header>
      <p className="cs-sources">{sourcesLine(data.sources)}</p>
      {!data.enabled ? (
        <div className="cs-off">
          <p className="cs-off-title">{t.off.title}</p>
          <p className="cs-muted">{t.off.text}</p>
          <ButtonLink to="/settings/agents" size="sm">
            {t.off.link}
          </ButtonLink>
        </div>
      ) : !data.reading ? (
        <p className="cs-muted">{t.waiting}</p>
      ) : (
        <>
          <p className="cs-muted">{interpolate(t.week, { date: formatCalendarDate(data.reading.week) })}</p>
          {data.reading.groups.length > 0 ? (
            <GroupList groups={data.reading.groups} />
          ) : (
            <p className="cs-muted">{t.empty}</p>
          )}
        </>
      )}
    </section>
  )
}

export function ClimateSignalsSection() {
  const resource = useResource(loadSignals)
  return (
    <div className="cs-wrap">
      <ResourceView resource={resource} loading={t.loading} shape="list" rows={3} error={t.failure}>
        {(data) => <SignalsView data={data} />}
      </ResourceView>
    </div>
  )
}
