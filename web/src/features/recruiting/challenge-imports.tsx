import { Check, CircleNotch, X } from '@phosphor-icons/react'
import { useEffect, useId, useRef, useState } from 'react'
import { Link } from 'react-router'
import { ApiError } from '../../api/fetch-json.js'
import { interpolate, plural } from '../../i18n/format.js'
import { Button } from '../../ui/button.js'
import { byNumber, byText, DataTable, dataColumns } from '../../ui/data-table.js'
import { FileDrop } from '../../ui/file-drop.js'
import { HelpTip } from '../../ui/help-tip.js'
import { StatusDot } from '../../ui/status-dot.js'
import { ChallengeImportError } from './api/client.js'
import {
  type Challenge,
  type ChallengeImportErrorCode,
  type ChallengeStatus,
  challengeCheckKeys,
  challengeWarnings,
  challengeZipBytes,
} from './api/schemas.js'
import { formatDollars } from './coding.js'
import { challengePath } from './coding-nav.js'
import { messages } from './messages.js'

const text = messages.imports

export const IMPORT_POLL_MS = 5_000

const statusOrder: Record<ChallengeStatus, number> = {
  draft: 0,
  error: 1,
  checking: 2,
  active: 3,
  archived: 4,
}

export const pendingChallenges = (challenges: readonly Challenge[]) =>
  challenges.filter((challenge) => challenge.status !== 'active' && challenge.status !== 'archived')

export const canPublish = (challenge: Challenge) =>
  challenge.status === 'draft' &&
  challenge.checkReport !== null &&
  challenge.checkReport.items.length > 0 &&
  challenge.checkReport.items.every((item) => item.ok || challengeWarnings.includes(item.key))

export const canCheck = (challenge: Challenge) =>
  challenge.status === 'error' || (challenge.status === 'draft' && !canPublish(challenge))

export const passedChecks = (challenge: Challenge) =>
  challenge.checkReport?.items.filter((item) => item.ok).length ?? 0

export function importFailure(error: unknown): { message: string; files: string[] } {
  if (error instanceof ChallengeImportError)
    return { message: text.errors[error.code] ?? text.errors.generic, files: error.files }
  return { message: text.errors.generic, files: [] }
}

export function precheckZip(file: { name: string; size: number }): ChallengeImportErrorCode | null {
  if (!file.name.toLowerCase().endsWith('.zip')) return 'not_zip'
  if (file.size > challengeZipBytes) return 'too_large'
  return null
}

export function statusDot(status: ChallengeStatus): 'agent' | 'ok' | 'risk' | 'idle' {
  if (status === 'error') return 'risk'
  if (status === 'checking') return 'agent'
  if (status === 'active') return 'ok'
  return 'idle'
}

export function CheckLines({ challenge }: { challenge: Challenge }) {
  if (challenge.status === 'checking') {
    return (
      <p className="rc-import-running">
        <CircleNotch className="rc-import-spin" aria-hidden="true" />
        {text.running}
      </p>
    )
  }
  const report = challenge.checkReport
  if (!report) return <p className="e-muted rc-import-none">{text.notRun}</p>
  const byKey = new Map(report.items.map((item) => [item.key, item]))
  return (
    <>
      <ul className="rc-import-checks">
        {challengeCheckKeys.map((key) => {
          const item = byKey.get(key)
          if (!item) return null
          return (
            <li key={key} className={item.ok ? 'ok' : challengeWarnings.includes(key) ? 'warned' : 'failed'}>
              {item.ok ? (
                <Check className="rc-import-check-icon" aria-hidden="true" />
              ) : (
                <X className="rc-import-check-icon" aria-hidden="true" />
              )}
              <span className="rc-import-check-text">
                <b>
                  <span className="e-visually-hidden">
                    {item.ok ? text.passed : challengeWarnings.includes(key) ? text.warned : text.failed}:{' '}
                  </span>
                  {text.checks[key]}
                </b>
                {item.detail ? <span className="rc-import-check-detail">{item.detail}</span> : null}
              </span>
            </li>
          )
        })}
      </ul>
      {challenge.status === 'error' ? <p className="e-muted rc-import-fix">{text.fixZip}</p> : null}
    </>
  )
}

type Act = (challenge: Challenge) => void

function columnsOf(busy: string | null, onPublish: Act, onCheck: Act) {
  const column = dataColumns<Challenge>()
  return column.columns([
    column.accessor('title', {
      id: 'title',
      header: text.columns.title,
      sortFn: byText,
      meta: { label: text.columns.title },
      cell: ({ row }) => (
        <span className="rc-import-title">
          <Link to={challengePath(row.original.id)}>{row.original.title}</Link>
          <span className="e-muted">
            {interpolate(text.meta, {
              minutes: row.original.durationMinutes,
              budget: formatDollars(row.original.budgetUsd),
            })}
          </span>
        </span>
      ),
    }),
    column.accessor((row) => statusOrder[row.status], {
      id: 'status',
      header: text.columns.status,
      sortFn: byNumber,
      meta: { label: text.columns.status },
      cell: ({ row }) => (
        <>
          <span className="rc-import-label">{text.columns.status}</span>
          <span className="rc-import-status">
            <StatusDot status={statusDot(row.original.status)} />
            {text.status[row.original.status]}
          </span>
        </>
      ),
    }),
    column.accessor((row) => passedChecks(row), {
      id: 'check',
      header: text.columns.check,
      sortFn: byNumber,
      meta: { label: text.columns.check },
      cell: ({ row }) => (
        <>
          <span className="rc-import-label">{text.columns.check}</span>
          <CheckLines challenge={row.original} />
        </>
      ),
    }),
    column.accessor((row) => (canPublish(row) ? 0 : 1), {
      id: 'actions',
      header: text.columns.actions,
      sortFn: byNumber,
      meta: { label: text.columns.actions },
      cell: ({ row }) => {
        const challenge = row.original
        const working = busy === challenge.id
        if (canPublish(challenge))
          return (
            <Button
              size="sm"
              variant="primary"
              disabled={working}
              data-publish={challenge.id}
              aria-label={interpolate(text.publishFor, { title: challenge.title })}
              onClick={() => onPublish(challenge)}
            >
              {text.publish}
            </Button>
          )
        if (canCheck(challenge))
          return (
            <Button
              size="sm"
              disabled={working}
              aria-label={interpolate(text.recheckFor, { title: challenge.title })}
              onClick={() => onCheck(challenge)}
            >
              {challenge.checkReport ? text.recheck : text.check}
            </Button>
          )
        return null
      },
    }),
  ])
}

export function ChallengeImportsView({
  challenges,
  busy = null,
  sending = null,
  failure = null,
  notice = '',
  onFile,
  onPublish,
  onCheck,
}: {
  challenges: readonly Challenge[]
  busy?: string | null
  sending?: string | null
  failure?: { message: string; files: string[] } | null
  notice?: string
  onFile: (file: File) => void
  onPublish: Act
  onCheck: Act
}) {
  const titleId = useId()
  const listId = useId()
  const pending = pendingChallenges(challenges)
  return (
    <section className="rc-imports" aria-labelledby={titleId}>
      <h2 id={titleId} className="rc-h">
        {text.title}
        <HelpTip label={text.title} text={text.help} />
      </h2>
      <FileDrop
        label={text.label}
        accept=".zip,application/zip"
        hint={text.hint}
        error={
          failure ? (
            <span role="alert">
              {failure.message}
              {failure.files.length > 0 ? (
                <span className="rc-import-files">
                  {interpolate(text.files, { files: failure.files.slice(0, 5).join(', ') })}
                </span>
              ) : null}
            </span>
          ) : undefined
        }
        disabled={sending !== null}
        onFile={onFile}
      />
      <p className="rc-import-notice" role="status">
        {sending ? interpolate(text.sending, { name: sending }) : notice}
      </p>
      {pending.length > 0 ? (
        <div className="rc-imports-list">
          <h3 id={listId} className="rc-brief-label">
            {text.listTitle} <span className="e-muted e-num">{pending.length}</span>
            <HelpTip label={text.listTitle} text={text.listHelp} />
          </h3>
          <DataTable
            className="rc-import-table"
            columns={columnsOf(busy, onPublish, onCheck)}
            rows={[...pending]}
            rowId={(row) => row.id}
            initialSorting={[{ id: 'status', desc: false }]}
          />
        </div>
      ) : null}
    </section>
  )
}

export function useChallengePolling(
  challenges: readonly Challenge[] | null,
  refresh: () => Promise<void>,
): void {
  const checking = challenges?.some((challenge) => challenge.status === 'checking') ?? false
  const latest = useRef(refresh)
  latest.current = refresh
  useEffect(() => {
    if (!checking) return
    const timer = setInterval(() => void latest.current().catch(() => undefined), IMPORT_POLL_MS)
    return () => clearInterval(timer)
  }, [checking])
}

export function useImportActions({
  importChallenge,
  checkChallenge,
  publishChallenge,
  onChange,
  onRefresh,
}: {
  importChallenge: (file: File) => Promise<{ challenge: Challenge; ignored: string[] }>
  checkChallenge: (id: string) => Promise<Challenge>
  publishChallenge: (id: string) => Promise<Challenge>
  onChange: (challenge: Challenge) => void
  onRefresh: () => Promise<void>
}) {
  const [busy, setBusy] = useState<string | null>(null)
  const [sending, setSending] = useState<string | null>(null)
  const [failure, setFailure] = useState<{ message: string; files: string[] } | null>(null)
  const [notice, setNotice] = useState('')

  const onFile = async (file: File) => {
    const early = precheckZip(file)
    setNotice('')
    if (early) {
      setFailure({ message: text.errors[early], files: [] })
      return
    }
    setFailure(null)
    setSending(file.name)
    try {
      const { challenge, ignored } = await importChallenge(file)
      onChange(challenge)
      const left = plural(ignored.length, text.ignored).replace('{files}', ignored.slice(0, 5).join(', '))
      setNotice([interpolate(text.imported, { title: challenge.title }), left].filter(Boolean).join(' '))
    } catch (error) {
      setFailure(importFailure(error))
    } finally {
      setSending(null)
    }
  }

  const run = async (challenge: Challenge, send: (id: string) => Promise<Challenge>, done: string) => {
    setBusy(challenge.id)
    setNotice('')
    try {
      const next = await send(challenge.id)
      onChange(next)
      setNotice(interpolate(done, { title: challenge.title }))
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        setNotice(done === text.published ? text.notChecked : text.closed)
        await onRefresh().catch(() => undefined)
      } else setNotice(text.errors.generic)
    } finally {
      setBusy(null)
    }
  }

  return {
    busy,
    sending,
    failure,
    notice,
    onFile: (file: File) => void onFile(file),
    onPublish: (challenge: Challenge) => void run(challenge, publishChallenge, text.published),
    onCheck: (challenge: Challenge) => void run(challenge, checkChallenge, text.rechecking),
  }
}
