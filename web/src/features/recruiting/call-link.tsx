import { useEffect, useState } from 'react'
import { ApiError } from '../../api/fetch-json.js'
import { interpolate, plural } from '../../i18n/format.js'
import { Button } from '../../ui/button.js'
import { DatePicker } from '../../ui/date-picker.js'
import { Dialog } from '../../ui/dialog.js'
import type { RecruitingClient } from './api/client.js'
import type { CallBoardRow, CallLink } from './api/schemas.js'
import { messages } from './messages.js'

const text = messages.callBoard.link
const MAX_DAYS = 30

export type CallLinkClient = Pick<RecruitingClient, 'previewCallLink' | 'renewCallLink'>

type Problem = 'refused' | 'failed' | 'loadFailed'

const problemOf = (error: unknown, otherwise: Problem): Problem =>
  error instanceof ApiError && error.status === 409 ? 'refused' : otherwise

export function dayAhead(days: number, now = new Date()): string {
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + days)
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`
}

export function CallLinkDialog({
  row,
  client,
  onClose,
  onSent,
}: {
  row: CallBoardRow
  client: CallLinkClient
  onClose: () => void
  onSent: (message: string) => void
}) {
  const [until, setUntil] = useState<string | null>(() => dayAhead(row.inviteDays))
  const [link, setLink] = useState<CallLink | null>(null)
  const [problem, setProblem] = useState<Problem | null>(null)
  const [sending, setSending] = useState(false)
  const name = row.candidateName

  useEffect(() => {
    if (!until) return
    let current = true
    setProblem(null)
    setLink(null)
    client.previewCallLink(row.applicationId, until).then(
      (next) => {
        if (current) setLink(next)
      },
      (error: unknown) => {
        if (current) setProblem(problemOf(error, 'loadFailed'))
      },
    )
    return () => {
      current = false
    }
  }, [client, row.applicationId, until])

  const send = () => {
    if (!until) return
    setSending(true)
    setProblem(null)
    client.renewCallLink(row.applicationId, until).then(
      ({ sent }) => onSent(interpolate(sent ? text.sent : text.waiting, { name })),
      (error: unknown) => {
        setSending(false)
        setProblem(problemOf(error, 'failed'))
      },
    )
  }

  return (
    <Dialog
      open
      onClose={() => {
        if (!sending) onClose()
      }}
      title={text.title}
      description={[interpolate(text.description, { name }), plural(row.stepsDone, text.keeps)]
        .filter(Boolean)
        .join(' ')}
    >
      <div className="rc-call-link">
        {link?.waitsReply ? null : (
          <DatePicker
            label={text.until}
            value={until}
            min={dayAhead(0)}
            max={dayAhead(MAX_DAYS)}
            disabled={sending}
            onChange={setUntil}
          />
        )}
        {link || problem || !until ? null : (
          <div className="rc-plan-bone" role="status" aria-busy="true">
            <i className="sk-bone" />
            <span className="e-visually-hidden">{text.loading}</span>
          </div>
        )}
        {link ? <p className="rc-plan-message">{link.text ?? text.waits}</p> : null}
        {problem ? (
          <p className="rc-error" role="alert">
            {text[problem]}
          </p>
        ) : null}
      </div>
      <div className="rc-plan-message-foot">
        <Button variant="quiet" disabled={sending} onClick={onClose}>
          {text.cancel}
        </Button>
        <Button
          variant="primary"
          disabled={!(link && until) || sending || problem === 'refused'}
          onClick={send}
        >
          {sending ? text.sending : text.send}
        </Button>
      </div>
    </Dialog>
  )
}
