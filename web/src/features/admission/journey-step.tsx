import { Warning } from '@phosphor-icons/react'
import { useState } from 'react'
import { z } from 'zod'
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

const draftSchema = z.object({ draft: z.string().nullable().optional(), needsText: z.boolean().optional() })

export type JourneyDraft = { draft: string; needsText: boolean }

export function journeyDraft(step: Pick<StepView, 'definition' | 'status' | 'output'>): JourneyDraft | null {
  if (!journeyActions.includes(step.definition.action) || step.status !== 'awaiting_approval') return null
  const parsed = draftSchema.safeParse(step.output ?? {})
  if (!parsed.success || !parsed.data.draft) return null
  return { draft: parsed.data.draft, needsText: Boolean(parsed.data.needsText) }
}

export const unfinished = (value: string) => placeholder.test(value)

export function templateLink(templateId: string, document: string): string {
  return `/settings/flows?${new URLSearchParams({ template: templateId, document }).toString()}`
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
    <textarea
      ref={ref}
      className={edited ? 'ad-message' : 'ad-message is-ai'}
      aria-label={label}
      value={value}
      rows={3}
      onChange={(event) => onChange(event.target.value)}
    />
  )
}

export function JourneyApproval({
  requestId,
  step,
  draft,
  templateId,
  onChanged,
  fetcher = fetch,
}: {
  requestId: string
  step: StepView
  draft: JourneyDraft
  templateId: string | null
  onChanged: () => void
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
    if (missing || empty || (!open && draft.needsText)) {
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
    <div className="ad-journey">
      <button
        type="button"
        className="ad-text-link"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
      >
        {open ? text.hide : text.show}
      </button>
      {open ? <Editor label={label} value={value} edited={edited} onChange={setValue} /> : null}
      {open && value.includes('{remuneracao}') ? <p className="ad-hint">{text.payHint}</p> : null}
      {open && missing ? (
        <p className="ad-hint" role={tried ? 'alert' : undefined}>
          <Warning aria-hidden="true" weight="bold" />
          {text.missing}
        </p>
      ) : null}
      <div className="ad-step-actions">
        {step.canDecide ? (
          <Button size="sm" variant="primary" disabled={busy} onClick={() => void approve()}>
            {busy ? messages.step.working : messages.step.approve}
          </Button>
        ) : null}
        {draft.needsText && templateId ? (
          <ButtonLink size="sm" to={templateLink(templateId, step.definition.name)}>
            {text.completeTemplate}
          </ButtonLink>
        ) : null}
        {failed ? (
          <p className="ad-error" role="alert">
            {messages.step.failed}
          </p>
        ) : null}
      </div>
    </div>
  )
}
