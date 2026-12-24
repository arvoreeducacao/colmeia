import { ArrowDown, ArrowUp, CaretDown, Pulse } from '@phosphor-icons/react'
import { type CSSProperties, useEffect, useId, useRef, useState } from 'react'
import { useResource } from '../../api/use-resource.js'
import { formatCalendarDate, interpolate, plural } from '../../i18n/format.js'
import { AiMark } from '../../ui/ai.js'
import { useAutoGrow } from '../../ui/auto-grow.js'
import { Button, ButtonLink } from '../../ui/button.js'
import { EmptyState, ErrorState } from '../../ui/empty-state.js'
import { HelpTip } from '../../ui/help-tip.js'
import { BusyBar } from '../../ui/resource-view.js'
import { Bone } from '../../ui/skeleton.js'
import { type Status, StatusDot } from '../../ui/status-dot.js'
import {
  type ClimateSignals,
  decideGroup,
  type GroupMove,
  type GroupReading,
  loadSignals,
  type Signal,
  signalSources,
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

export const SHIFT = 0.5

export type Shift = 'up' | 'down' | 'same'

export function shiftOf(signal: Pick<Signal, 'current' | 'previous'>): Shift {
  if (signal.previous === null) return 'same'
  const change = signal.current - signal.previous
  if (change <= -SHIFT) return 'down'
  if (change >= SHIFT) return 'up'
  return 'same'
}

export function comparedWith(signal: Signal): string | null {
  if (signal.previous === null) return null
  return interpolate(signal.source === 'survey' ? t.versusCompany : t.versusBefore, {
    value: decimal(signal.previous),
  })
}

export type NoteColumn = { id: string; label: string }

const columnId = (signal: Pick<Signal, 'source' | 'topic'>) => `${signal.source}:${signal.topic}`

export function noteColumns(groups: readonly GroupReading[]): NoteColumn[] {
  const found = new Map<string, NoteColumn & { source: Signal['source'] }>()
  for (const signal of groups.flatMap((group) => group.signals)) {
    const id = columnId(signal)
    if (!found.has(id))
      found.set(id, {
        id,
        source: signal.source,
        label: signal.source === 'checkin' ? signal.topic : t.columns[signal.source],
      })
  }
  return [...found.values()]
    .sort((a, b) => signalSources.indexOf(a.source) - signalSources.indexOf(b.source))
    .map(({ id, label }) => ({ id, label }))
}

export const fellCount = (groups: readonly GroupReading[]) =>
  groups.filter((group) => group.teamName !== null && group.direction === 'worse').length

export function decidedLine(group: GroupReading): string {
  const leader = group.leader?.name ?? ''
  const time = group.decidedAt ? timeFormat.format(new Date(group.decidedAt)) : ''
  return interpolate(group.sent ? t.sent : t.notSent, { leader, time })
}

const directionRank: Record<GroupReading['direction'], number> = { worse: 0, steady: 1, better: 2 }

const lowest = (group: GroupReading) => Math.min(...group.signals.map((signal) => signal.current), 5)

export function byAttention(groups: readonly GroupReading[]): GroupReading[] {
  const rank = (group: GroupReading) => [
    group.teamName === null ? 0 : 1,
    group.status === 'proposed' ? 0 : 1,
    directionRank[group.direction],
    lowest(group),
  ]
  return [...groups].sort((a, b) => {
    const left = rank(a)
    const right = rank(b)
    const index = left.findIndex((value, position) => value !== right[position])
    if (index >= 0) return (left[index] ?? 0) - (right[index] ?? 0)
    return (a.teamName ?? '').localeCompare(b.teamName ?? '', 'pt-BR')
  })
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

const shiftIcon = { up: ArrowUp, down: ArrowDown } as const

function Note({ label, signal }: { label: string; signal: Signal | undefined }) {
  if (!signal)
    return (
      <div className="cs-note is-same">
        <dt>{label}</dt>
        <dd className="cs-note-none">
          <span aria-hidden="true">–</span>
          <span className="e-visually-hidden">{t.noNote}</span>
        </dd>
      </div>
    )
  const shift = shiftOf(signal)
  const compared = comparedWith(signal)
  const Icon = shift === 'same' ? null : shiftIcon[shift]
  return (
    <div className={`cs-note is-${shift}`}>
      <dt>{label}</dt>
      <dd>
        <b className="cs-note-value">
          {decimal(signal.current)}
          {Icon ? <Icon weight="bold" aria-hidden="true" /> : null}
          {shift === 'same' ? null : <span className="e-visually-hidden">{t.shift[shift]}</span>}
        </b>
        {compared ? <span className="cs-note-before">{compared}</span> : null}
      </dd>
    </div>
  )
}

function Message({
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
  const [text, setText] = useState(group.message ?? '')
  const edited = text !== (group.message ?? '')
  const ref = useAutoGrow(text)
  const id = useId()
  return (
    <div className="cs-message">
      <label className="cs-label" htmlFor={id}>
        {interpolate(t.messageLabel, { leader: group.leader?.name ?? '' })}
      </label>
      <textarea
        ref={ref}
        id={id}
        className={edited ? 'cs-text' : 'cs-text is-ai'}
        value={text}
        rows={3}
        onChange={(event) => setText(event.target.value)}
      />
      <p className="cs-written">
        {edited ? null : (
          <span className="cs-tag">
            <AiMark />
            {t.tag}
          </span>
        )}
        <span>{t.delivery}</span>
      </p>
      {error ? (
        <p className="cs-failed" role="alert">
          <StatusDot status="risk" />
          {t.failed}
        </p>
      ) : null}
      <div className="cs-actions">
        <Button
          variant={primary ? 'primary' : 'default'}
          disabled={busy}
          onClick={() => onApprove(edited && text.trim() ? text : undefined)}
        >
          {busy ? t.working : t.approve}
        </Button>
        <Button variant="tertiary" disabled={busy} onClick={onDismiss}>
          {t.dismiss}
        </Button>
      </div>
    </div>
  )
}

function Themes({ themes }: { themes: readonly string[] }) {
  if (themes.length === 0) return null
  return (
    <div>
      <p className="cs-label">{t.themes}</p>
      <ul className="cs-themes">
        {themes.map((theme) => (
          <li key={theme}>{theme}</li>
        ))}
      </ul>
    </div>
  )
}

function teamMeta(group: GroupReading): string {
  return [
    t.direction[group.direction],
    group.teamName !== null && group.leader ? interpolate(t.ledBy, { leader: group.leader.name }) : null,
    plural(group.people, t.people),
  ]
    .filter(Boolean)
    .join(' · ')
}

function rowState(group: GroupReading, open: boolean): string | null {
  if (group.status === 'proposed') return open ? null : t.ready
  if (group.status === 'approved') return decidedLine(group)
  return null
}

function GroupRow({
  row,
  columns,
  open,
  primary,
  busy,
  error,
  onToggle,
  onMove,
}: {
  row: Row
  columns: readonly NoteColumn[]
  open: boolean
  primary: boolean
  busy: boolean
  error: boolean
  onToggle: () => void
  onMove: (move: GroupMove, message?: string) => void
}) {
  const { group, phase } = row
  const id = useId()
  const name = group.teamName ?? t.company
  if (phase === 'gone') return null
  if (phase === 'undo')
    return (
      <li className="cs-team is-quiet">
        <p className="cs-line" role="status">
          {interpolate(t.dismissed, { team: name })}
          <Button variant="tertiary" size="sm" disabled={busy} onClick={() => onMove('undo')}>
            {t.undo}
          </Button>
        </p>
      </li>
    )
  const state = rowState(group, open)
  const names = ['cs-team', open ? 'is-open' : '', phase === 'leaving' ? 'is-leaving' : '']
  return (
    <li className={names.filter(Boolean).join(' ')}>
      <div className="cs-row">
        <div className="cs-who">
          <h3 className="cs-name">
            <StatusDot status={directionDot[group.direction]} />
            <button type="button" aria-expanded={open} aria-controls={id} onClick={onToggle}>
              {name}
            </button>
          </h3>
          <p className="cs-meta">{teamMeta(group)}</p>
        </div>
        <dl className="cs-notes">
          {columns.map((column) => (
            <Note
              key={column.id}
              label={column.label}
              signal={group.signals.find((signal) => columnId(signal) === column.id)}
            />
          ))}
        </dl>
        <span className="cs-state">
          {state ? (
            <span className={row.fresh ? 'e-fresh' : undefined} role={row.fresh ? 'status' : undefined}>
              {state}
            </span>
          ) : null}
          <CaretDown aria-hidden="true" />
        </span>
      </div>
      <div className="cs-detail" id={id} hidden={!open}>
        <div className="cs-reading-text">
          <p className="cs-summary">{group.summary}</p>
          <Themes themes={group.themes} />
        </div>
        {group.status === 'proposed' ? (
          <Message
            group={group}
            primary={primary}
            busy={busy}
            error={error}
            onApprove={(message) => onMove('approve', message)}
            onDismiss={() => onMove('dismiss')}
          />
        ) : (
          <div>
            <p className="cs-label">{t.suggestion}</p>
            <p className="cs-summary">{group.action}</p>
          </div>
        )}
      </div>
    </li>
  )
}

export const foldable = (group: GroupReading) =>
  group.teamName !== null && group.status !== 'proposed' && group.direction !== 'worse'

export function GroupList({ groups }: { groups: readonly GroupReading[] }) {
  const [folded] = useState(() => new Set(groups.filter(foldable).map((group) => group.id)))
  const [all, setAll] = useState(false)
  const [rows, setRows] = useState<Row[]>(() =>
    byAttention(groups).map((group) => ({
      group,
      phase: group.status === 'dismissed' ? 'gone' : 'shown',
      fresh: false,
    })),
  )
  const [opened, setOpened] = useState<ReadonlySet<string>>(() => {
    const first = firstProposed(rows)
    return new Set(first ? [first] : [])
  })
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
  const toggle = (id: string) =>
    setOpened((current) => {
      const next = new Set(current)
      if (!next.delete(id)) next.add(id)
      return next
    })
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
  const columns = noteColumns(groups)
  const foldedCount = rows.filter((row) => folded.has(row.group.id) && row.phase !== 'gone').length
  const visible = all ? rows : rows.filter((row) => !folded.has(row.group.id))
  return (
    <div className="cs-board" style={{ '--cs-columns': columns.length } as CSSProperties}>
      <div className="cs-row cs-columns" aria-hidden="true">
        <span>{t.columns.team}</span>
        <span className="cs-notes">
          {columns.map((column) => (
            <span key={column.id}>{column.label}</span>
          ))}
        </span>
        <span />
      </div>
      <ul className="cs-teams">
        {visible.map((row) => (
          <GroupRow
            key={row.group.id}
            row={row}
            columns={columns}
            open={opened.has(row.group.id)}
            primary={row.group.id === primary}
            busy={busy === row.group.id}
            error={failed === row.group.id}
            onToggle={() => toggle(row.group.id)}
            onMove={(kind, message) => void move(row.group.id, kind, message)}
          />
        ))}
      </ul>
      {foldedCount > 0 ? (
        <Button variant="tertiary" className="cs-fold" onClick={() => setAll((value) => !value)}>
          {all ? t.hideSteady : plural(foldedCount, t.showSteady)}
        </Button>
      ) : null}
    </div>
  )
}

function ReadingHead({ title, meta, help = false }: { title: string; meta?: string; help?: boolean }) {
  return (
    <header className="cs-head">
      <h2 className="cs-title" id="cs-title">
        {title}
        {help ? <HelpTip label={t.title} text={t.help} /> : null}
      </h2>
      {meta ? (
        <p className="cs-meta cs-source">
          <AiMark />
          {meta}
        </p>
      ) : null}
    </header>
  )
}

function readingMeta(data: ClimateSignals): string {
  const week = data.reading ? interpolate(t.week, { date: formatCalendarDate(data.reading.week) }) : t.weekly
  return `${week} · ${sourcesLine(data.sources)}`
}

function ReadingBody({ data }: { data: ClimateSignals }) {
  if (!data.enabled)
    return (
      <EmptyState
        icon={Pulse}
        title={t.off.title}
        text={t.off.text}
        action={<ButtonLink to="/settings/agents">{t.off.link}</ButtonLink>}
      />
    )
  if (!data.reading) return <EmptyState icon={Pulse} title={t.waiting.title} text={t.waiting.text} />
  if (data.reading.groups.length === 0)
    return <EmptyState icon={Pulse} title={t.empty.title} text={t.empty.text} />
  return <GroupList groups={data.reading.groups} />
}

export function SignalsView({ data }: { data: ClimateSignals }) {
  const groups = data.enabled ? (data.reading?.groups ?? []) : []
  return (
    <section className="cs-reading" aria-labelledby="cs-title">
      <ReadingHead
        title={groups.length > 0 ? plural(fellCount(groups), t.headline) : t.title}
        meta={data.enabled ? readingMeta(data) : undefined}
        help={groups.length > 0}
      />
      <ReadingBody data={data} />
    </section>
  )
}

const boneRows = [
  { name: '96px', meta: '148px' },
  { name: '132px', meta: '212px', open: true },
  { name: '108px', meta: '196px' },
]

function SignalsBones() {
  return (
    <section className="cs-reading" aria-labelledby="cs-title" aria-busy="true">
      <header className="cs-head">
        <h2 className="cs-title" id="cs-title">
          {t.title}
        </h2>
        <Bone className="cs-meta-bone" />
      </header>
      <div
        className="cs-board sk"
        role="status"
        aria-label={t.loading}
        style={{ '--cs-columns': 3 } as CSSProperties}
      >
        <span className="cs-row cs-columns" />
        <div className="cs-teams">
          {boneRows.map((row) => (
            <div key={row.name} className={row.open ? 'cs-team is-open' : 'cs-team'}>
              <div className="cs-row">
                <div className="cs-who">
                  <Bone width={row.name} height={14} />
                  <Bone width={row.meta} />
                </div>
                <div className="cs-notes">
                  {['first', 'second', 'third'].map((key) => (
                    <div key={key} className="cs-note">
                      <Bone width="28px" height={14} />
                      <Bone width="56px" />
                    </div>
                  ))}
                </div>
              </div>
              {row.open ? (
                <div className="cs-detail">
                  <div className="cs-reading-text">
                    <Bone width="92%" />
                    <Bone width="64%" />
                    <Bone width="38%" />
                  </div>
                  <div className="cs-message">
                    <Bone width="44%" />
                    <Bone height={92} className="cs-text-bone" />
                    <Bone width="148px" height={36} className="cs-text-bone" />
                  </div>
                </div>
              ) : null}
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}

export function ClimateSignalsSection() {
  const resource = useResource(loadSignals)
  if (resource.status === 'loading') return <SignalsBones />
  if (resource.status === 'error')
    return (
      <section className="cs-reading" aria-labelledby="cs-title">
        <ReadingHead title={t.title} />
        <ErrorState
          title={t.failure.title}
          text={t.failure.text}
          retry={t.failure.retry}
          onRetry={resource.retry ?? (() => window.location.reload())}
        />
      </section>
    )
  return (
    <>
      <SignalsView data={resource.data} />
      {resource.refreshing ? <BusyBar /> : null}
    </>
  )
}
