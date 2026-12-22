import { WhatsappLogo } from '@phosphor-icons/react'
import { useState } from 'react'
import { ApiError } from '../../api/fetch-json.js'
import { Button } from '../../ui/button.js'
import { Dialog } from '../../ui/dialog.js'
import type { RecruitingClient } from './api/client.js'
import type { CodingNotice } from './api/schemas.js'
import { messages } from './messages.js'

const text = messages.coding.plan.notice

type Phase = 'closed' | 'loading' | 'ready' | 'sending' | 'failed' | 'loadFailed' | 'refused'

const refused = (error: unknown) => error instanceof ApiError && error.status === 409

export function CodingNoticeButton({
  applicationId,
  client,
  disabled,
  label,
}: {
  applicationId: string
  client: Pick<RecruitingClient, 'previewCodingNotice' | 'sendCodingNotice'>
  disabled: boolean
  label: string
}) {
  const [phase, setPhase] = useState<Phase>('closed')
  const [notice, setNotice] = useState<CodingNotice | null>(null)
  const [sent, setSent] = useState(false)
  const open = () => {
    setSent(false)
    setNotice(null)
    setPhase('loading')
    client.previewCodingNotice(applicationId).then(
      (next) => {
        setNotice(next)
        setPhase((current) => (current === 'loading' ? 'ready' : current))
      },
      (error: unknown) => setPhase(refused(error) ? 'refused' : 'loadFailed'),
    )
  }
  const send = () => {
    setPhase('sending')
    client.sendCodingNotice(applicationId, notice?.whatsappClosed ?? false).then(
      () => {
        setPhase('closed')
        setSent(true)
      },
      (error: unknown) => setPhase(refused(error) ? 'refused' : 'failed'),
    )
  }
  const problem =
    phase === 'refused'
      ? text.closed
      : phase === 'failed'
        ? text.failed
        : phase === 'loadFailed'
          ? text.loadFailed
          : null
  const closed = notice?.whatsappClosed ?? false
  const noWay = closed && !notice?.hasEmail
  return (
    <>
      <Button disabled={disabled} onClick={open}>
        {label}
      </Button>
      <span className="rc-plan-status" role="status">
        {sent ? text.sent : null}
      </span>
      <Dialog
        open={phase !== 'closed'}
        onClose={() => {
          if (phase !== 'sending') setPhase('closed')
        }}
        title={text.title}
        description={text.description}
      >
        {phase === 'loading' ? (
          <div className="rc-plan-bone" role="status" aria-busy="true">
            <i className="sk-bone" />
            <span className="e-visually-hidden">{text.loading}</span>
          </div>
        ) : null}
        {notice ? (
          <p className="rc-plan-message" lang={notice.locale === 'en' ? 'en' : 'pt-BR'}>
            {notice.text}
          </p>
        ) : null}
        {closed ? (
          <div className="rc-way" role="status">
            <p>
              <WhatsappLogo aria-hidden="true" />
              <span>{noWay ? text.noWay : text.byEmail}</span>
            </p>
          </div>
        ) : null}
        {problem ? (
          <p className="rc-error" role="alert">
            {problem}
          </p>
        ) : null}
        <div className="rc-plan-message-foot">
          <Button variant="quiet" disabled={phase === 'sending'} onClick={() => setPhase('closed')}>
            {text.cancel}
          </Button>
          <Button
            variant="primary"
            disabled={!notice || noWay || phase === 'sending' || phase === 'refused'}
            onClick={send}
          >
            {phase === 'sending' ? text.sending : closed ? text.sendEmail : text.send}
          </Button>
        </div>
      </Dialog>
    </>
  )
}
