import { ChatText, WarningCircle } from '@phosphor-icons/react'
import { type FormEvent, useState } from 'react'
import { useParams } from 'react-router'
import { formatCalendarDate, interpolate } from '../../i18n/format.js'
import { useSession } from '../../session/session-context.js'
import { Button, ButtonLink } from '../../ui/button.js'
import { DatePicker } from '../../ui/date-picker.js'
import { EmptyState } from '../../ui/empty-state.js'
import { FieldLabel, FieldNotes, useFieldIds } from '../../ui/field.js'
import { Textarea } from '../../ui/input.js'
import { ModelHead } from '../../ui/model-head.js'
import { ResourceView } from '../../ui/resource-view.js'
import { Select } from '../../ui/select.js'
import { SideSection } from '../admission/email-sheet.js'
import { localDate } from '../admission/view.js'
import { useReloadable } from '../time/use-reloadable.js'
import { leaveTalkOut, loadTalk, saveTalk, type TalkInput, type TalkPage } from './api.js'
import { messages } from './messages.js'
import { Crumb } from './offboarding-page.js'
import { firstName } from './view.js'

const t = messages.talk

export type TalkDraft = {
  happenedOn: string | null
  heldBy: string | null
  reason: string | null
  notes: string
}
type Problems = Partial<Record<keyof TalkDraft, string>>

export function talkDraftOf(page: TalkPage, viewerId: string): TalkDraft {
  const { talk, planned, asked } = page
  const hostOr = (id: string | null | undefined) =>
    page.hosts.some((host) => host.id === id) ? (id as string) : null
  return {
    happenedOn: talk?.happenedOn ?? (planned && planned.date <= page.today ? planned.date : page.today),
    heldBy: hostOr(talk?.heldBy?.id) ?? hostOr(planned?.heldBy) ?? hostOr(viewerId),
    reason: talk ? talk.reason : (asked?.reason ?? null),
    notes: talk?.notes ?? '',
  }
}

export function talkProblems(draft: TalkDraft): Problems {
  return {
    ...(draft.happenedOn ? {} : { happenedOn: t.errors.day }),
    ...(draft.heldBy ? {} : { heldBy: t.errors.host }),
    ...(draft.reason ? {} : { reason: t.errors.reason }),
    ...(draft.notes.trim() ? {} : { notes: t.errors.notes }),
  }
}

export function talkSummary({ talk, planned, today, canRecord }: TalkPage): string {
  if (talk) {
    const date = formatCalendarDate(localDate(new Date(talk.recordedAt)))
    return talk.recordedByName
      ? interpolate(t.summary.recorded, { name: talk.recordedByName, date })
      : interpolate(t.summary.recordedOn, { date })
  }
  if (planned && planned.date >= today)
    return interpolate(t.summary.planned, { date: formatCalendarDate(planned.date) })
  return canRecord ? t.summary.open : t.summary.waits
}

export function readersText(leadersRead: TalkPage['leadersRead']): string {
  if (leadersRead.includes('notes')) return t.readers.notes
  return leadersRead.includes('reason') ? t.readers.reason : t.readers.nothing
}

export function TalkForm({
  page,
  viewerId,
  save,
  leaveOut,
  onClose,
}: {
  page: TalkPage
  viewerId: string
  save: (input: TalkInput) => Promise<unknown>
  leaveOut: (() => Promise<unknown>) | null
  onClose: (() => void) | null
}) {
  const [draft, setDraft] = useState(() => talkDraftOf(page, viewerId))
  const [problems, setProblems] = useState<Problems>({})
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const notesLabel = interpolate(t.fields.notes, { name: firstName(page.person.name) })
  const ids = useFieldIds({ label: notesLabel, error: problems.notes })
  const set = (patch: Partial<TalkDraft>) => {
    setDraft((current) => ({ ...current, ...patch }))
    setProblems((current) =>
      Object.fromEntries(Object.entries(current).filter(([field]) => !(field in patch))),
    )
  }
  const run = async (work: () => Promise<unknown>) => {
    setBusy(true)
    setFailed(false)
    try {
      await work()
    } catch {
      setFailed(true)
      setBusy(false)
    }
  }
  const submit = (event: FormEvent) => {
    event.preventDefault()
    const found = talkProblems(draft)
    setProblems(found)
    if (Object.keys(found).length > 0) return
    void run(() =>
      save({
        happenedOn: draft.happenedOn ?? page.today,
        heldBy: draft.heldBy ?? viewerId,
        reason: draft.reason,
        notes: draft.notes.trim(),
      }),
    )
  }
  return (
    <form className="of-talk-form" noValidate onSubmit={submit}>
      <div className="of-talk-pair">
        <DatePicker
          label={t.fields.day}
          error={problems.happenedOn}
          max={page.today}
          value={draft.happenedOn}
          onChange={(happenedOn) => set({ happenedOn })}
        />
        <Select
          label={t.fields.host}
          error={problems.heldBy}
          options={page.hosts.map((host) => ({ value: host.id, label: host.name }))}
          value={draft.heldBy}
          onChange={(heldBy) => set({ heldBy })}
        />
      </div>
      <Select
        label={t.fields.reason}
        placeholder={t.fields.reasonPlaceholder}
        error={problems.reason}
        options={page.reasons.map((name) => ({ value: name, label: name }))}
        value={draft.reason}
        onChange={(reason) => set({ reason })}
      />
      <div className="e-field">
        <FieldLabel ids={ids} label={notesLabel} />
        <Textarea
          id={ids.controlId}
          rows={10}
          maxLength={8000}
          value={draft.notes}
          aria-invalid={problems.notes ? true : undefined}
          aria-describedby={ids.describedBy}
          onChange={(event) => set({ notes: event.target.value })}
        />
        <FieldNotes ids={ids} error={problems.notes} />
      </div>
      <div className="of-actions">
        <Button type="submit" variant="primary" disabled={busy}>
          {busy ? t.saving : t.save}
        </Button>
        {onClose ? (
          <Button disabled={busy} onClick={onClose}>
            {t.cancel}
          </Button>
        ) : null}
        {leaveOut ? (
          <Button disabled={busy} onClick={() => void run(leaveOut)}>
            {t.none}
          </Button>
        ) : null}
      </div>
      {failed ? (
        <p className="e-field-error" role="alert">
          <WarningCircle weight="fill" aria-hidden="true" />
          {t.errors.failed}
        </p>
      ) : null}
    </form>
  )
}

function TalkFacts({ page, talk }: { page: TalkPage; talk: NonNullable<TalkPage['talk']> }) {
  const facts = [
    { label: t.fields.day, value: formatCalendarDate(talk.happenedOn) },
    { label: t.fields.host, value: talk.heldBy?.name },
    { label: t.fields.reason, value: talk.reason },
  ].filter((fact) => fact.value)
  return (
    <>
      <dl className="of-facts of-talk-facts">
        {facts.map((fact) => (
          <div key={fact.label}>
            <dt>{fact.label}</dt>
            <dd>{fact.value}</dd>
          </div>
        ))}
      </dl>
      {talk.notes ? (
        <section className="of-talk-notes">
          <h3>{interpolate(t.fields.notes, { name: firstName(page.person.name) })}</h3>
          <p>{talk.notes}</p>
        </section>
      ) : null}
    </>
  )
}

export function ExitTalkView({
  requestId,
  page,
  viewerId,
  initialEditing = false,
  save,
  leaveOut,
}: {
  requestId: string
  page: TalkPage
  viewerId: string
  initialEditing?: boolean
  save: (input: TalkInput) => Promise<unknown>
  leaveOut: () => Promise<unknown>
}) {
  const [editing, setEditing] = useState(initialEditing)
  const { talk, asked, canRecord } = page
  if (!page.voluntary)
    return (
      <EmptyState
        icon={ChatText}
        title={t.notVoluntary.title}
        text={t.notVoluntary.text}
        action={<ButtonLink to={`/offboardings/${requestId}`}>{t.notVoluntary.back}</ButtonLink>}
      />
    )
  const writes = canRecord && (editing || !talk)
  return (
    <>
      <ModelHead
        title={t.title}
        summary={talkSummary(page)}
        actions={
          talk && canRecord && !editing ? <Button onClick={() => setEditing(true)}>{t.change}</Button> : null
        }
      />
      <div className="adm-email-page">
        <div className="adm-email-main">
          {writes ? (
            <TalkForm
              page={page}
              viewerId={viewerId}
              save={save}
              leaveOut={page.canLeaveOut ? leaveOut : null}
              onClose={talk ? () => setEditing(false) : null}
            />
          ) : talk ? (
            <TalkFacts page={page} talk={talk} />
          ) : (
            <p className="mo-muted">{t.summary.open}</p>
          )}
        </div>
        <aside className="adm-email-side">
          {asked ? (
            <SideSection title={t.asked}>
              {asked.reason ? <p>{asked.reason}</p> : null}
              {asked.comment ? <p className="of-talk-asked">{asked.comment}</p> : null}
              {asked.reason || asked.comment ? null : <p>{t.askedNothing}</p>}
            </SideSection>
          ) : null}
          <SideSection title={t.readers.title}>
            <p>{readersText(page.leadersRead)}</p>
          </SideSection>
        </aside>
      </div>
    </>
  )
}

export function ExitTalkPage() {
  const { requestId = '' } = useParams()
  const session = useSession()
  const { resource, reload } = useReloadable(() => (signal) => loadTalk(requestId, signal))
  const page = resource.status === 'ready' ? resource.data : null
  return (
    <>
      <Crumb
        name={page?.person.name}
        inside={{ to: `/offboardings/${encodeURIComponent(requestId)}?phase=last_day`, label: t.title }}
      />
      <div className="e-body">
        <ResourceView resource={resource} loading={t.loading} shape="form" error={t.failure}>
          {(data) => (
            <ExitTalkView
              key={`${data.talk?.recordedAt ?? 'new'}:${data.canLeaveOut}`}
              requestId={requestId}
              page={data}
              viewerId={session.person.id}
              save={async (input) => {
                await saveTalk(requestId, input)
                reload()
              }}
              leaveOut={async () => {
                await leaveTalkOut(requestId, 'exit_talk', t.noneReason)
                reload()
              }}
            />
          )}
        </ResourceView>
      </div>
    </>
  )
}
