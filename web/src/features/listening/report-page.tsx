import { CaretRight, LockKey, MagnifyingGlass, ShieldWarning, WarningCircle } from '@phosphor-icons/react'
import { type FormEvent, useEffect, useId, useState } from 'react'
import { Link, useParams } from 'react-router'
import { ApiError } from '../../api/fetch-json.js'
import { formatCalendarDate, interpolate, plural } from '../../i18n/format.js'
import { pageTitle } from '../../shell/page-header.js'
import { Button, ButtonLink } from '../../ui/button.js'
import { EmptyState } from '../../ui/empty-state.js'
import { HelpTip } from '../../ui/help-tip.js'
import { ResourceView } from '../../ui/resource-view.js'
import { StatusDot } from '../../ui/status-dot.js'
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
import { listeningMessages } from './messages.js'
import { isPasskeyRequired } from './passkey-api.js'
import { PasskeyPrompt } from './passkey-prompt.js'
import { relativeDay, situationDot, situationOf, timeZone } from './view.js'

const text = listeningMessages.report
const inbox = listeningMessages.inbox

export const detailSituation = (report: ReportDetail) =>
  situationOf({ status: report.status, lastMessageFrom: report.messages.at(-1)?.author ?? null })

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

function ReportCard({ report }: { report: ReportDetail }) {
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
        {report.reporter
          ? interpolate(text.identifiedBy, { name: report.reporter.name })
          : inbox.reporter.anonymous}
      </p>
      <p className="ls-report-text">{report.content}</p>
    </section>
  )
}

function Conversation({ report }: { report: ReportDetail }) {
  return (
    <section className="ls-conversation" aria-labelledby="ls-conversation-title">
      <h2 id="ls-conversation-title" className="ls-section-title">
        {text.conversationTitle}
      </h2>
      {report.messages.length === 0 ? (
        <p className="e-muted ls-none">{text.noMessages}</p>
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
              <p className="ls-message-text">{message.text}</p>
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}

type ReplyState = 'idle' | 'busy' | 'empty' | 'failed' | 'forbidden' | 'locked'

function ReplyForm({
  report,
  onSaved,
  onLocked,
}: {
  report: ReportDetail
  onSaved: (report: ReportDetail) => void
  onLocked?: () => void
}) {
  const id = useId()
  const [reply, setReply] = useState('')
  const [state, setState] = useState<ReplyState>('idle')
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!reply.trim()) {
      setState('empty')
      return
    }
    setState('busy')
    try {
      onSaved(await replyToReport(report.id, reply.trim()))
      setReply('')
      setState('idle')
    } catch (error) {
      if (isPasskeyRequired(error)) {
        setState('locked')
        onLocked?.()
      } else setState(error instanceof ListeningRequestError && error.status === 403 ? 'forbidden' : 'failed')
    }
  }
  const hint = [report.identified ? text.reply.identified : text.reply.anonymous]
  if (report.status === 'closed') hint.push(text.reply.closed)
  const problem =
    state === 'empty' || state === 'failed' || state === 'forbidden' || state === 'locked'
      ? text.reply[state]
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
      <div className="ls-reply-foot">
        <span className="ls-count e-num">
          {interpolate(text.reply.count, {
            count: reply.length.toLocaleString('pt-BR'),
            max: MAX_REPLY_LENGTH.toLocaleString('pt-BR'),
          })}
        </span>
        <Button type="submit" variant="primary" disabled={state === 'busy'}>
          {state === 'busy' ? text.reply.sending : text.reply.send}
        </Button>
      </div>
    </form>
  )
}

function SituationBox({
  report,
  onSaved,
  onLocked,
}: {
  report: ReportDetail
  onSaved: (report: ReportDetail) => void
  onLocked?: () => void
}) {
  const [state, setState] = useState<'idle' | 'busy' | 'failed' | 'locked'>('idle')
  const situation = detailSituation(report)
  const change = async (status: 'in_review' | 'closed') => {
    setState('busy')
    try {
      onSaved(await setReportStatus(report.id, status))
      setState('idle')
    } catch (error) {
      const needsPasskey = isPasskeyRequired(error)
      setState(needsPasskey ? 'locked' : 'failed')
      if (needsPasskey) onLocked?.()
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
      {state === 'failed' || state === 'locked' ? (
        <p className="ls-problem" role="alert">
          <WarningCircle aria-hidden="true" />
          {text.actions[state]}
        </p>
      ) : null}
    </section>
  )
}

function Details({ report }: { report: ReportDetail }) {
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
        <dd>{report.reporter?.name ?? inbox.reporter.anonymous}</dd>
      </dl>
    </section>
  )
}

export type OpeningGroup = { key: string; name: string; times: number; lastAt: string }

export function groupOpenings(openings: readonly ReportOpening[]) {
  const groups = new Map<string, OpeningGroup>()
  for (const opening of openings.filter((row) => row.allowed)) {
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
  }
}

function Openings({ report }: { report: ReportDetail }) {
  const { readers, refused } = groupOpenings(report.openings)
  return (
    <section className="e-card ls-card ls-side-box" aria-labelledby="ls-openings-title">
      <h2 id="ls-openings-title" className="ls-side-title">
        {text.openingsTitle}
        <HelpTip label={text.openingsTitle} text={text.openingsHelp} align="end" />
      </h2>
      {readers.length === 0 && refused.length === 0 ? (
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
  onLocked,
}: {
  report: ReportDetail
  onSaved: (report: ReportDetail) => void
  onLocked?: () => void
}) {
  return (
    <div className="ls-report-layout">
      <div className="ls-main">
        <ReportCard report={report} />
        <Conversation report={report} />
        <ReplyForm report={report} onSaved={onSaved} onLocked={onLocked} />
      </div>
      <aside className="ls-side" aria-label={text.detailsTitle}>
        <SituationBox report={report} onSaved={onSaved} onLocked={onLocked} />
        <Details report={report} />
        <Openings report={report} />
      </aside>
    </div>
  )
}

const errorStatus = (error: unknown) => (error instanceof ApiError ? error.status : null)

export function ReportPage() {
  const { reportId = '' } = useParams()
  return <ReportView key={reportId} reportId={reportId} />
}

function ReportView({ reportId }: { reportId: string }) {
  const { resource, reload } = useReloadable(() => loadReport(reportId))
  const [saved, setSaved] = useState<ReportDetail | null>(null)
  const [actionLocked, setActionLocked] = useState(false)
  const report = saved?.id === reportId ? saved : resource.status === 'ready' ? resource.data : null
  const loadLocked = resource.status === 'error' && isPasskeyRequired(resource.error)
  const locked = loadLocked || actionLocked
  const status = resource.status === 'error' && !loadLocked ? errorStatus(resource.error) : null
  const title = report ? interpolate(text.title, { protocol: report.protocol }) : text.untitled
  const unlock = () => {
    setActionLocked(false)
    reload()
  }
  return (
    <>
      <TopBar title={title} />
      <div className="e-body ls-body">
        {locked ? <PasskeyPrompt onDone={unlock} /> : null}
        {status === 403 ? (
          <EmptyState icon={LockKey} title={text.forbidden.title} text={text.forbidden.text} />
        ) : status === 404 ? (
          <EmptyState
            icon={MagnifyingGlass}
            title={text.notFound.title}
            text={text.notFound.text}
            action={<ButtonLink to="/listening">{text.back}</ButtonLink>}
          />
        ) : loadLocked ? null : report ? (
          <ReportBody report={report} onSaved={setSaved} onLocked={() => setActionLocked(true)} />
        ) : (
          <ResourceView resource={resource} loading={text.loading} shape="thread" error={text.failure}>
            {(data) => <ReportBody report={data} onSaved={setSaved} onLocked={() => setActionLocked(true)} />}
          </ResourceView>
        )}
      </div>
    </>
  )
}
