import { CaretRight, LockKey, MagnifyingGlass, ShieldWarning, WarningCircle } from '@phosphor-icons/react'
import { type FormEvent, type ReactNode, useEffect, useId, useState } from 'react'
import { Link, useParams } from 'react-router'
import { fromBase64Url, type HolderKey, sealFor } from '../../../../src/e2e/index.js'
import { ApiError } from '../../api/fetch-json.js'
import { formatCalendarDate, interpolate, plural } from '../../i18n/format.js'
import { useSession } from '../../session/session-context.js'
import { pageTitle } from '../../shell/page-header.js'
import { Button, ButtonLink } from '../../ui/button.js'
import { EmptyState } from '../../ui/empty-state.js'
import { HelpTip } from '../../ui/help-tip.js'
import { ListEmpty } from '../../ui/list-empty.js'
import { ResourceView } from '../../ui/resource-view.js'
import { StatusDot } from '../../ui/status-dot.js'
import { loadPeople } from '../people/load.js'
import { useReloadable } from '../time/use-reloadable.js'
import {
  ListeningRequestError,
  loadReport,
  MAX_REPLY_LENGTH,
  type ReportDetail,
  type ReportOpening,
  replyToReport,
  setReportStatus,
} from './api.js'
import { InvolvedBox } from './involved.js'
import { sendSealedReply } from './e2e-api.js'
import { listeningMessages } from './messages.js'
import { legacyOpened, type Opened, openReport, type Piece } from './report-open.js'
import { useVaultData } from './use-vault.js'
import { useVaultSession, type VaultSession } from './vault-session.js'
import { UnlockedBar, VaultGate } from './vault-ui.js'
import { hourOf, relativeDay, situationDot, situationOf, timeZone } from './view.js'

const text = listeningMessages.report
const inbox = listeningMessages.inbox
const vault = listeningMessages.vault

export const detailSituation = (report: ReportDetail) =>
  situationOf({ status: report.status, lastMessageFrom: report.messages.at(-1)?.author ?? null })

export function reporterLabel(report: ReportDetail, name: string | null): string {
  const known = report.reporter?.name ?? name
  if (known) return interpolate(text.identifiedBy, { name: known })
  return report.identified ? inbox.reporter.identified : inbox.reporter.anonymous
}

const pieceNote = (piece: Exclude<Piece, { kind: 'text' }>) =>
  piece.kind === 'locked'
    ? vault.gate.lockedPiece
    : piece.kind === 'unshared'
      ? vault.gate.notShared
      : vault.gate.cannotOpen

function PieceText({ piece, className }: { piece: Piece; className: string }) {
  if (piece.kind === 'text') return <p className={className}>{piece.text}</p>
  return <p className={`${className} e-muted`}>{pieceNote(piece)}</p>
}

const closedDay = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date(iso))

function TopBar({ title }: { title: string }) {
  useEffect(() => {
    document.title = pageTitle(title)
  }, [title])
  return (
    <header className="e-top">
      <nav aria-label={text.crumb} className="ls-crumb">
        <Link className="ls-crumb-link" to="/listening">
          {text.crumb}
        </Link>
        <CaretRight aria-hidden="true" />
        <h1 aria-current="page">{title}</h1>
      </nav>
    </header>
  )
}

function ReportCard({
  report,
  opened,
  reporterName,
}: {
  report: ReportDetail
  opened: Opened
  reporterName: string | null
}) {
  const situation = detailSituation(report)
  return (
    <section className="e-card ls-card ls-report" aria-labelledby="ls-report-title">
      <header className="ls-card-head">
        <h2 id="ls-report-title" className="ls-card-title">
          {text.reportTitle}
        </h2>
        <span className="ls-pill">
          <StatusDot status={situationDot[situation]} />
          {inbox.situation[situation]}
        </span>
      </header>
      <p className="ls-report-meta">
        {interpolate(text.receivedLine, {
          date: formatCalendarDate(report.receivedOn, 'long'),
          via: text.via[report.channel],
        })}
        <span aria-hidden="true"> · </span>
        {reporterLabel(report, reporterName)}
      </p>
      <PieceText piece={opened.content} className="ls-report-text" />
    </section>
  )
}

function Conversation({ report, opened }: { report: ReportDetail; opened: Opened }) {
  return (
    <section className="ls-conversation" aria-labelledby="ls-conversation-title">
      <h2 id="ls-conversation-title" className="ls-section-title">
        {text.conversationTitle}
      </h2>
      {report.messages.length === 0 ? (
        <ListEmpty title={text.noMessages} />
      ) : (
        <ol className="ls-thread">
          {report.messages.map((message) => (
            <li key={message.id} className={`ls-message ls-from-${message.author}`}>
              <p className="ls-message-head">
                <b>
                  {message.author === 'reporter'
                    ? text.reporterAuthor
                    : (message.person?.name ?? text.unknownPerson)}
                </b>
                <time dateTime={message.at}>{relativeDay(message.at)}</time>
              </p>
              <PieceText
                piece={opened.messages[message.id] ?? { kind: 'locked' }}
                className="ls-message-text"
              />
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}

type ReplyState = 'idle' | 'busy' | 'empty' | 'failed' | 'forbidden' | 'stale' | 'noKey'

const holderKeysOf = (report: ReportDetail): HolderKey[] => {
  const holders = report.holders
  if (!holders) return []
  return [
    ...holders.recipients.map((item) => ({
      kind: 'recipient' as const,
      id: item.keyId,
      publicKey: fromBase64Url(item.publicKey),
    })),
    ...(holders.recovery
      ? [
          {
            kind: 'recovery' as const,
            id: holders.recovery.id,
            publicKey: fromBase64Url(holders.recovery.publicKey),
          },
        ]
      : []),
    ...(holders.reporter
      ? [
          {
            kind: 'reporter' as const,
            id: holders.reporter.id,
            publicKey: fromBase64Url(holders.reporter.publicKey),
          },
        ]
      : []),
  ]
}

export const repliesAreSealed = (report: ReportDetail) => (report.holders?.recipients.length ?? 0) > 0

async function sendSealed(
  report: ReportDetail,
  reply: string,
  reporterId: string | null,
): Promise<ReportDetail> {
  const id = crypto.randomUUID()
  const sealed = await sealFor(reply, { kind: 'message', id, field: 'text' }, holderKeysOf(report))
  await sendSealedReply(report.id, {
    id,
    sealed: sealed.ciphertext,
    envelopes: sealed.envelopes,
    ...(reporterId ? { reporterPersonId: reporterId } : {}),
  })
  return loadReport(report.id)(new AbortController().signal)
}

function ReplyForm({
  report,
  session,
  reporterId,
  onSaved,
  onStale,
}: {
  report: ReportDetail
  session: VaultSession | null
  reporterId: string | null
  onSaved: (report: ReportDetail) => void
  onStale?: () => void
}) {
  const id = useId()
  const [reply, setReply] = useState('')
  const [state, setState] = useState<ReplyState>('idle')
  const [sentAt, setSentAt] = useState<string | null>(null)
  const sealed = repliesAreSealed(report)
  const locked = sealed && !session
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!reply.trim()) {
      setState('empty')
      return
    }
    setState('busy')
    try {
      const saved = sealed
        ? await sendSealed(report, reply.trim(), reporterId)
        : await replyToReport(report.id, reply.trim())
      onSaved(saved)
      setReply('')
      setState('idle')
      setSentAt(hourOf(new Date().toISOString()))
    } catch (error) {
      if (error instanceof ListeningRequestError && error.status === 409) {
        setState(error.code === 'no_key' ? 'noKey' : 'stale')
        if (error.code !== 'no_key') onStale?.()
        return
      }
      setState(error instanceof ListeningRequestError && error.status === 403 ? 'forbidden' : 'failed')
    }
  }
  const hint = [report.identified ? text.reply.identified : text.reply.anonymous]
  if (report.status === 'closed') hint.push(text.reply.closed)
  const problem =
    state === 'empty' || state === 'failed' || state === 'forbidden'
      ? text.reply[state]
      : state === 'stale'
        ? vault.gate.staleHolders
        : state === 'noKey'
          ? vault.gate.noKey
          : null
  return (
    <form className="e-card ls-card ls-reply" onSubmit={(event) => void submit(event)} noValidate>
      <label className="ls-reply-label" htmlFor={`${id}-text`}>
        {text.reply.label}
      </label>
      <p id={`${id}-hint`} className="ls-reply-hint">
        {hint.join(' ')}
      </p>
      <textarea
        id={`${id}-text`}
        className="ls-textarea"
        rows={5}
        maxLength={MAX_REPLY_LENGTH}
        value={reply}
        disabled={locked}
        aria-describedby={`${id}-hint${problem ? ` ${id}-problem` : ''}`}
        aria-invalid={state === 'empty'}
        onChange={(event) => {
          setReply(event.target.value)
          if (state === 'empty') setState('idle')
        }}
      />
      {problem ? (
        <p id={`${id}-problem`} className="ls-problem" role="alert">
          <WarningCircle aria-hidden="true" />
          {problem}
        </p>
      ) : null}
      {sentAt ? (
        <p className="ls-sent e-fresh" role="status">
          {interpolate(vault.gate.replySent, { time: sentAt })}
        </p>
      ) : null}
      <div className="ls-reply-foot">
        <span className="ls-count e-num">
          {locked
            ? vault.gate.replyLocked
            : interpolate(text.reply.count, {
                count: reply.length.toLocaleString('pt-BR'),
                max: MAX_REPLY_LENGTH.toLocaleString('pt-BR'),
              })}
        </span>
        <Button type="submit" variant="primary" disabled={state === 'busy' || locked}>
          {state === 'busy' ? text.reply.sending : text.reply.send}
        </Button>
      </div>
    </form>
  )
}

function SituationBox({
  report,
  onSaved,
}: {
  report: ReportDetail
  onSaved: (report: ReportDetail) => void
}) {
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle')
  const situation = detailSituation(report)
  const change = async (status: 'in_review' | 'closed') => {
    setState('busy')
    try {
      onSaved(await setReportStatus(report.id, status))
      setState('idle')
    } catch {
      setState('failed')
    }
  }
  const hint =
    situation === 'closed' && report.closedAt
      ? interpolate(text.situationHint.closed, { date: formatCalendarDate(closedDay(report.closedAt)) })
      : text.situationHint[situation]
  return (
    <section className="e-card ls-card ls-side-box" aria-labelledby="ls-situation-title">
      <h2 id="ls-situation-title" className="ls-side-title">
        {text.situationTitle}
      </h2>
      <p className="ls-situation-now">
        <StatusDot status={situationDot[situation]} />
        <b>{inbox.situation[situation]}</b>
      </p>
      <p className="ls-side-hint">{hint}</p>
      <div className="ls-side-actions">
        {report.status === 'received' ? (
          <Button size="sm" disabled={state === 'busy'} onClick={() => void change('in_review')}>
            {text.actions.review}
          </Button>
        ) : null}
        {report.status === 'closed' ? (
          <Button size="sm" disabled={state === 'busy'} onClick={() => void change('in_review')}>
            {text.actions.reopen}
          </Button>
        ) : (
          <Button size="sm" disabled={state === 'busy'} onClick={() => void change('closed')}>
            {text.actions.close}
          </Button>
        )}
      </div>
      {state === 'failed' ? (
        <p className="ls-problem" role="alert">
          <WarningCircle aria-hidden="true" />
          {text.actions.failed}
        </p>
      ) : null}
    </section>
  )
}

function Details({ report, reporterName }: { report: ReportDetail; reporterName: string | null }) {
  return (
    <section className="e-card ls-card ls-side-box" aria-labelledby="ls-details-title">
      <h2 id="ls-details-title" className="ls-side-title">
        {text.detailsTitle}
      </h2>
      <dl className="ls-details">
        <dt>{text.details.protocol}</dt>
        <dd className="ls-mono">{report.protocol}</dd>
        <dt>{text.details.channel}</dt>
        <dd>{inbox.channel[report.channel]}</dd>
        <dt>{text.details.received}</dt>
        <dd>{formatCalendarDate(report.receivedOn, 'long')}</dd>
        <dt>{text.details.reporter}</dt>
        <dd>
          {report.reporter?.name ??
            reporterName ??
            (report.identified ? inbox.reporter.identified : inbox.reporter.anonymous)}
        </dd>
      </dl>
    </section>
  )
}

export type OpeningGroup = { key: string; name: string; times: number; lastAt: string }

export type ContextSearchEntry = { key: string; who: string; about: string; at: string }

const isSearch = (opening: ReportOpening) => opening.allowed && opening.about !== null

export function groupOpenings(openings: readonly ReportOpening[]) {
  const groups = new Map<string, OpeningGroup>()
  for (const opening of openings.filter((row) => row.allowed && !isSearch(row))) {
    const key = opening.person?.id ?? 'unknown'
    const group = groups.get(key)
    if (group) {
      group.times += 1
      if (opening.at > group.lastAt) group.lastAt = opening.at
    } else {
      groups.set(key, { key, name: opening.person?.name ?? text.unknownPerson, times: 1, lastAt: opening.at })
    }
  }
  return {
    readers: [...groups.values()].sort((a, b) => b.lastAt.localeCompare(a.lastAt)),
    refused: openings.filter((row) => !row.allowed).sort((a, b) => b.at.localeCompare(a.at)),
    searches: openings
      .filter(isSearch)
      .map(
        (opening, index): ContextSearchEntry => ({
          key: `${opening.person?.id ?? 'unknown'}-${opening.about?.id ?? index}-${opening.at}-${index}`,
          who: opening.person?.name ?? text.unknownPerson,
          about: opening.about?.name ?? text.unknownPerson,
          at: opening.at,
        }),
      )
      .sort((a, b) => b.at.localeCompare(a.at)),
  }
}

function Openings({ report }: { report: ReportDetail }) {
  const { readers, refused, searches } = groupOpenings(report.openings)
  return (
    <section className="e-card ls-card ls-side-box" aria-labelledby="ls-openings-title">
      <h2 id="ls-openings-title" className="ls-side-title">
        {text.openingsTitle}
        <HelpTip label={text.openingsTitle} text={text.openingsHelp} align="end" />
      </h2>
      {readers.length === 0 && refused.length === 0 && searches.length === 0 ? (
        <p className="ls-side-hint">{text.noOpenings}</p>
      ) : null}
      <ul className="ls-openings">
        {refused.map((attempt) => (
          <li key={`${attempt.person?.id ?? 'unknown'}-${attempt.at}`} className="ls-refused">
            <ShieldWarning aria-hidden="true" />
            <span>
              <b>{attempt.person?.name ?? text.unknownPerson}</b>
              <small>
                {text.refused} · {relativeDay(attempt.at)}
              </small>
            </span>
          </li>
        ))}
        {searches.map((search) => (
          <li key={search.key}>
            <span>
              <b>{interpolate(text.searchEntry, { who: search.who, about: search.about })}</b>
              <small>{relativeDay(search.at)}</small>
            </span>
          </li>
        ))}
        {readers.map((reader) => (
          <li key={reader.key}>
            <span>
              <b>{reader.name}</b>
              <small>
                {plural(reader.times, text.times)} ·{' '}
                {interpolate(text.lastTime, { when: relativeDay(reader.lastAt) })}
              </small>
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}

export function ReportBody({
  report,
  onSaved,
  opened = legacyOpened(report),
  session = null,
  gate = null,
  reporterName = null,
  onStale,
}: {
  report: ReportDetail
  onSaved: (report: ReportDetail) => void
  opened?: Opened
  session?: VaultSession | null
  gate?: ReactNode
  reporterName?: string | null
  onStale?: () => void
}) {
  return (
    <div className="ls-report-layout">
      <div className="ls-main">
        {gate}
        <ReportCard report={report} opened={opened} reporterName={reporterName} />
        <Conversation report={report} opened={opened} />
        <ReplyForm
          report={report}
          session={session}
          reporterId={opened.reporterId}
          onSaved={onSaved}
          onStale={onStale}
        />
      </div>
      <aside className="ls-side" aria-label={text.detailsTitle}>
        <SituationBox report={report} onSaved={onSaved} />
        <InvolvedBox key={report.id} reportId={report.id} initial={report.involved} />
        <Details report={report} reporterName={reporterName} />
        <Openings report={report} />
      </aside>
    </div>
  )
}

function useOpened(report: ReportDetail | null, session: VaultSession | null): Opened | null {
  const [opened, setOpened] = useState<Opened | null>(null)
  useEffect(() => {
    if (!report) return
    let current = true
    openReport(report, session).then((value) => {
      if (current) setOpened(value)
    })
    return () => {
      current = false
    }
  }, [report, session])
  return report ? opened : null
}

function useReporterName(reporterId: string | null): string | null {
  const [name, setName] = useState<string | null>(null)
  useEffect(() => {
    if (!reporterId) return
    const controller = new AbortController()
    loadPeople(controller.signal).then(
      (people) => setName(people.rows.find((row) => row.id === reporterId)?.name ?? null),
      () => undefined,
    )
    return () => controller.abort()
  }, [reporterId])
  return reporterId ? name : null
}

function SealedReportBody({
  report,
  onSaved,
  onStale,
}: {
  report: ReportDetail
  onSaved: (report: ReportDetail) => void
  onStale: () => void
}) {
  const session = useVaultSession()
  const { person } = useSession()
  const { resource: vaultData, reload } = useVaultData()
  const opened = useOpened(report, session)
  const reporterName = useReporterName(opened?.reporterId ?? null)
  const needsKey = report.sealed?.content != null || repliesAreSealed(report)
  const data = vaultData.status === 'ready' ? vaultData.data : null
  let gate: ReactNode = null
  if (session) gate = <UnlockedBar session={session} />
  else if (needsKey && data?.status)
    gate = (
      <VaultGate
        status={data.status}
        holder={data.recovery?.holder ?? null}
        recoveryReady={Boolean(data.recovery?.key)}
        person={{ id: person.id, name: person.name }}
        onChanged={reload}
      />
    )
  return (
    <ReportBody
      report={report}
      onSaved={onSaved}
      opened={opened ?? undefined}
      session={session}
      gate={gate}
      reporterName={reporterName}
      onStale={onStale}
    />
  )
}

const errorStatus = (error: unknown) => (error instanceof ApiError ? error.status : null)

export function ReportPage() {
  const { reportId = '' } = useParams()
  return <ReportScreen key={reportId} reportId={reportId} />
}

function ReportScreen({ reportId }: { reportId: string }) {
  const { resource, reload } = useReloadable(() => loadReport(reportId))
  const [saved, setSaved] = useState<ReportDetail | null>(null)
  const refresh = () => {
    setSaved(null)
    reload()
  }
  const report = saved?.id === reportId ? saved : resource.status === 'ready' ? resource.data : null
  const status = resource.status === 'error' ? errorStatus(resource.error) : null
  const title = report ? interpolate(text.title, { protocol: report.protocol }) : text.untitled
  return (
    <>
      <TopBar title={title} />
      <div className="e-body ls-body">
        {status === 403 ? (
          <EmptyState icon={LockKey} title={text.forbidden.title} text={text.forbidden.text} />
        ) : status === 404 ? (
          <EmptyState
            icon={MagnifyingGlass}
            title={text.notFound.title}
            text={text.notFound.text}
            action={<ButtonLink to="/listening">{text.back}</ButtonLink>}
          />
        ) : report ? (
          <SealedReportBody report={report} onSaved={setSaved} onStale={refresh} />
        ) : (
          <ResourceView resource={resource} loading={text.loading} shape="thread" aside error={text.failure}>
            {(data) => <SealedReportBody report={data} onSaved={setSaved} onStale={refresh} />}
          </ResourceView>
        )}
      </div>
    </>
  )
}
