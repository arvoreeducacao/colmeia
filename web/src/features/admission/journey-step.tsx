import { Warning } from '@phosphor-icons/react'
import { useState } from 'react'
import { z } from 'zod'
import { interpolate } from '../../i18n/format.js'
import { AiMark, AiTag } from '../../ui/ai.js'
import { useAutoGrow } from '../../ui/auto-grow.js'
import { Button, ButtonLink } from '../../ui/button.js'
import { approveJourneyStep, type StepView } from './api.js'
import { messages } from './messages.js'

const text = messages.journeyStep

export const journeyActions: readonly string[] = [
  'send_journey_message',
  'send_checkin',
  'read_checkin',
  'draft_email',
  'nudge_leader',
]

const leaderActions: readonly string[] = ['read_checkin', 'nudge_leader']

const placeholder = /\[cole aqui[^\]]*\]/i
const placeholders = /(\[cole aqui[^\]]*\])/gi

const draftSchema = z.object({ draft: z.string().nullable().optional(), needsText: z.boolean().optional() })

export type JourneyDraft = { draft: string; needsText: boolean }

export function journeyDraft(step: Pick<StepView, 'definition' | 'status' | 'output'>): JourneyDraft | null {
  if (!journeyActions.includes(step.definition.action) || step.status !== 'awaiting_approval') return null
  const parsed = draftSchema.safeParse(step.output ?? {})
  if (!parsed.success || !parsed.data.draft) return null
  return { draft: parsed.data.draft, needsText: Boolean(parsed.data.needsText) }
}

export const unfinished = (value: string) => placeholder.test(value)

const sentSchema = z.object({ sentAt: z.string().nullable().optional() })
const FRESH_MS = 60_000

const clock = (value: string) =>
  new Intl.DateTimeFormat('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'America/Sao_Paulo',
  }).format(new Date(value))

export function sentLine(
  step: Pick<StepView, 'definition' | 'output'>,
  recipients: { person: string; leader: string | null },
  now: Date = new Date(),
): { text: string; fresh: boolean } | null {
  if (!journeyActions.includes(step.definition.action)) return null
  const parsed = sentSchema.safeParse(step.output ?? {})
  const sentAt = parsed.success ? parsed.data.sentAt : null
  if (!sentAt) return null
  const name = leaderActions.includes(step.definition.action) ? recipients.leader : recipients.person
  if (!name) return null
  return {
    text: interpolate(text.sent, { name, time: clock(sentAt) }),
    fresh: now.getTime() - new Date(sentAt).getTime() < FRESH_MS,
  }
}

export function templateLink(templateId: string, document: string): string {
  return `/settings/flows?${new URLSearchParams({ template: templateId, document }).toString()}`
}

export function markedParts(value: string): { text: string; mark: boolean; start: number }[] {
  let start = 0
  return value
    .split(placeholders)
    .filter((part) => part !== '')
    .map((part) => {
      const piece = { text: part, mark: placeholder.test(part), start }
      start += part.length
      return piece
    })
}

function Editor({
  label,
  value,
  edited,
  onChange,
}: {
  label: string
  value: string
  edited: boolean
  onChange: (value: string) => void
}) {
  const ref = useAutoGrow(value)
  return (
    <div className={edited ? 'adm-draft e-ai-draft is-owned' : 'adm-draft e-ai-draft'}>
      <div className="adm-message-box e-ai-wash">
        <div className="adm-message-marks" aria-hidden="true">
          {markedParts(value).map((part) =>
            part.mark ? <mark key={part.start}>{part.text}</mark> : <span key={part.start}>{part.text}</span>,
          )}
          {'\n'}
        </div>
        <textarea
          ref={ref}
          className="adm-message"
          aria-label={label}
          value={value}
          rows={3}
          onChange={(event) => onChange(event.target.value)}
        />
      </div>
      {edited ? null : (
        <AiTag>
          <span className="adm-ai-tag">
            <AiMark />
            {text.writtenByAi}
          </span>
        </AiTag>
      )}
    </div>
  )
}

export function JourneyApproval({
  requestId,
  step,
  draft,
  templateId,
  onChanged,
  lead = false,
  fetcher = fetch,
}: {
  requestId: string
  step: StepView
  draft: JourneyDraft
  templateId: string | null
  onChanged: () => void
  lead?: boolean
  fetcher?: typeof fetch
}) {
  const [open, setOpen] = useState(draft.needsText)
  const [value, setValue] = useState(draft.draft)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const edited = value !== draft.draft
  const missing = unfinished(value)
  const empty = value.trim() === ''
  const label = leaderActions.includes(step.definition.action)
    ? text.leaderMessage
    : step.definition.action === 'draft_email'
      ? text.personEmail
      : text.personMessage
  const [tried, setTried] = useState(false)
  const approve = async () => {
    if (!open) {
      setOpen(true)
      if (missing) setTried(true)
      return
    }
    if (missing || empty) {
      setOpen(true)
      setTried(true)
      return
    }
    setBusy(true)
    setFailed(false)
    try {
      await approveJourneyStep(requestId, step.key, edited ? value.trim() : null, fetcher)
      onChanged()
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="adm-journey">
      <button
        type="button"
        className="adm-text-link"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
      >
        {open ? text.hide : text.show}
      </button>
      {open ? <Editor label={label} value={value} edited={edited} onChange={setValue} /> : null}
      {open && value.includes('{remuneracao}') ? <p className="adm-hint">{text.payHint}</p> : null}
      {open && missing ? (
        <p className="adm-hint" role={tried ? 'alert' : undefined}>
          <Warning aria-hidden="true" weight="bold" />
          {text.missing}
        </p>
      ) : null}
      <div className="adm-step-actions">
        {step.canDecide ? (
          <Button
            size="sm"
            variant={lead ? 'primary' : 'default'}
            disabled={busy}
            onClick={() => void approve()}
          >
            {busy ? messages.step.working : text.approveAndSend}
          </Button>
        ) : null}
        {draft.needsText && templateId ? (
          <ButtonLink size="sm" to={templateLink(templateId, step.definition.name)}>
            {text.completeTemplate}
          </ButtonLink>
        ) : null}
        {failed ? (
          <p className="adm-error" role="alert">
            {messages.step.failed}
          </p>
        ) : null}
      </div>
    </div>
  )
}
