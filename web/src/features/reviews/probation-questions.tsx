import { CaretRight, ClipboardText } from '@phosphor-icons/react'
import { type FormEvent, type ReactNode, useEffect, useRef, useState } from 'react'
import { Link, useBlocker } from 'react-router'
import { probationText } from '../../../../src/reviews/probation/slack.js'
import { useResource } from '../../api/use-resource.js'
import { interpolate } from '../../i18n/format.js'
import { useSession } from '../../session/session-context.js'
import { BrandMark } from '../../shell/brand-mark.js'
import { pageTitle } from '../../shell/page-header.js'
import { AlertDialog } from '../../ui/alert-dialog.js'
import { Button, ButtonLink } from '../../ui/button.js'
import { ConfirmPopover } from '../../ui/confirm-popover.js'
import { Dialog } from '../../ui/dialog.js'
import { EmptyState } from '../../ui/empty-state.js'
import { FilterTabs } from '../../ui/filter-tabs.js'
import { ModelHead } from '../../ui/model-head.js'
import { ResourceView } from '../../ui/resource-view.js'
import { StatusDot } from '../../ui/status-dot.js'
import { newRow, type QuestionRow, QuestionRows } from '../learning/question-rows.js'
import {
  approveQuestions,
  type ExtraQuestions,
  loadExtraQuestions,
  type QuestionsState,
  saveQuestionDraft,
} from './probation-api.js'
import { probationMessages } from './probation-messages.js'

const t = probationMessages.questions
const maxQuestions = 10
const groups = ['person', 'leader'] as const
type Group = (typeof groups)[number]
type Rows = Record<Group, QuestionRow[]>

const dayText = (at: string) =>
  new Date(at).toLocaleDateString('pt-BR', {
    day: 'numeric',
    month: 'long',
    timeZone: 'America/Sao_Paulo',
  })

const rowsOf = ({ person, leader }: ExtraQuestions): Rows => ({
  person: person.map((text) => newRow('text', text)),
  leader: leader.map((text) => newRow('text', text)),
})
const textsOf = (rows: Rows): ExtraQuestions => ({
  person: rows.person.map((row) => row.text.trim()),
  leader: rows.leader.map((row) => row.text.trim()),
})
const sameQuestions = (a: ExtraQuestions, b: ExtraQuestions) =>
  groups.every(
    (group) => a[group].length === b[group].length && a[group].every((text, at) => text === b[group][at]),
  )
const tooShort = (rows: readonly QuestionRow[]) => rows.some((row) => row.text.trim().length < 3)

function State({ draft, approvedAt }: { draft: boolean; approvedAt: string | null }) {
  return (
    <span className="pq-state">
      {draft ? <StatusDot status="warn" /> : null}
      {draft || !approvedAt ? t.state.draft : interpolate(t.state.approved, { date: dayText(approvedAt) })}
    </span>
  )
}

export function QuestionsLineView({ state }: { state: QuestionsState | null }) {
  const quiet = state !== null && state.draft === null
  return (
    <section className={quiet ? 'pq-line is-quiet' : 'pq-line'} aria-labelledby="pq-line-title">
      <div className="pq-line-text">
        <h3 className="pq-line-title" id="pq-line-title">
          {t.title}
        </h3>
        {state && !state.approvedAt ? (
          <span className="pq-state">
            <StatusDot status="warn" />
            {t.state.held}
          </span>
        ) : null}
        {state?.approvedAt ? <State draft={state.draft !== null} approvedAt={state.approvedAt} /> : null}
      </div>
      <ButtonLink to="/probation/questions" size="sm" variant={quiet ? 'tertiary' : 'default'}>
        {t.review}
      </ButtonLink>
    </section>
  )
}

export function QuestionsLine() {
  const resource = useResource(loadExtraQuestions)
  return <QuestionsLineView state={resource.status === 'ready' ? resource.data : null} />
}

const sampleDueOn = () => new Date(Date.now() + 10 * 86_400_000).toLocaleDateString('en-CA')

export function SlackPreview({ questions, dueOn }: { questions: ExtraQuestions; dueOn: string }) {
  const [day, setDay] = useState<'45' | '90'>('90')
  const { person, leader } = t.preview.names
  const last = day === '90'
  const opening: Record<Group, string> = {
    person: probationText.askPerson(person, Number(day), true),
    leader: probationText.askLeader(leader, person, Number(day), dueOn),
  }
  return (
    <div className="pq-messages">
      <FilterTabs
        label={t.preview.days}
        tabs={(['45', '90'] as const).map((id) => ({ id, label: interpolate(t.preview.day, { day: id }) }))}
        value={day}
        onChange={setDay}
      />
      {groups.map((group) => (
        <figure className="pq-message" key={group}>
          <figcaption>{t.preview[group]}</figcaption>
          <div className="pq-message-card">
            <BrandMark />
            <p className="pq-message-app">{t.preview.app}</p>
            <p className="pq-message-text">
              {opening[group] +
                (last ? probationText.extra(questions[group].filter((text) => text !== '')) : '')}
            </p>
          </div>
        </figure>
      ))}
    </div>
  )
}

function noteOf(draft: boolean, approvedAt: string | null): string {
  if (!draft) return t.note.approved
  return approvedAt ? interpolate(t.note.again, { date: dayText(approvedAt) }) : t.note.first
}

type Work = 'idle' | 'saving' | 'saved' | 'approving' | 'failed'

export function QuestionsEditor({
  initial,
  save = saveQuestionDraft,
  approve = approveQuestions,
  guard,
}: {
  initial: QuestionsState
  save?: (questions: ExtraQuestions) => Promise<QuestionsState>
  approve?: (questions: ExtraQuestions) => Promise<QuestionsState>
  guard?: (dirty: boolean) => ReactNode
}) {
  const [state, setState] = useState(initial)
  const [rows, setRows] = useState<Rows>(() => rowsOf(initial.draft ?? initial))
  const [work, setWork] = useState<Work>('idle')
  const [checked, setChecked] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [previewing, setPreviewing] = useState(false)
  const form = useRef<HTMLFormElement>(null)
  const current = textsOf(rows)
  const dirty = !sameQuestions(current, state.draft ?? state)
  const draft = dirty || state.draft !== null
  const busy = work === 'saving' || work === 'approving'

  const valid = () => {
    setChecked(true)
    if (!groups.some((group) => tooShort(rows[group]))) return true
    requestAnimationFrame(() =>
      [...(form.current?.querySelectorAll('textarea') ?? [])]
        .find((field) => field.value.trim().length < 3)
        ?.focus(),
    )
    return false
  }
  const send = async (kind: 'saving' | 'approving') => {
    setWork(kind)
    try {
      setState(await (kind === 'saving' ? save : approve)(current))
      setChecked(false)
      setConfirming(false)
      setWork(kind === 'saving' ? 'saved' : 'idle')
    } catch {
      setWork('failed')
    }
  }
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (dirty && !busy && valid()) void send('saving')
  }
  const status = work === 'failed' && !confirming ? t.failed : work === 'saved' && !dirty ? t.saved : null

  return (
    <form ref={form} className="e-model pq" noValidate onSubmit={submit}>
      <div className="pq-head">
        <ModelHead
          title={t.title}
          summary={
            <>
              <State draft={draft} approvedAt={state.approvedAt} />
              <span className="pq-note">{noteOf(draft, state.approvedAt)}</span>
            </>
          }
          actions={
            <>
              <Button onClick={() => setPreviewing(true)}>{t.preview.open}</Button>
              {dirty ? (
                <Button type="submit" disabled={busy}>
                  {work === 'saving' ? t.saving : t.save}
                </Button>
              ) : null}
              {draft ? (
                <ConfirmPopover
                  open={confirming}
                  onOpenChange={(open) => {
                    if (open && !valid()) return
                    setConfirming(open)
                    if (work === 'failed') setWork('idle')
                  }}
                  trigger={
                    <Button variant="primary" disabled={busy}>
                      {t.approve}
                    </Button>
                  }
                  title={t.confirm.title}
                  text={state.approvedAt ? t.confirm.again : t.confirm.first}
                  confirmLabel={work === 'approving' ? t.approving : t.confirm.confirm}
                  cancelLabel={t.confirm.cancel}
                  busy={work === 'approving'}
                  error={work === 'failed' ? t.failed : null}
                  onConfirm={() => void send('approving')}
                />
              ) : null}
            </>
          }
        />
        <p className={work === 'failed' ? 'pq-status is-error' : 'pq-status'} role="status">
          {status}
        </p>
      </div>
      {groups.map((group) => (
        <section className="pq-group" key={group} aria-labelledby={`pq-${group}`}>
          <div>
            <h3 className="pq-group-title" id={`pq-${group}`}>
              {t.groups[group].title} {group === 'leader' ? <span>{t.groups.leader.optional}</span> : null}
            </h3>
            <p className="pq-group-text">{t.groups[group].text}</p>
          </div>
          {rows[group].length === 0 ? <p className="pq-group-text">{t.groups[group].empty}</p> : null}
          <QuestionRows
            hideLegend
            legend={t.groups[group].title}
            rows={rows[group]}
            max={maxQuestions}
            error={checked && tooShort(rows[group]) ? t.problem : undefined}
            onChange={(next) => {
              setRows((before) => ({ ...before, [group]: next }))
              if (work === 'saved' || work === 'failed') setWork('idle')
            }}
          />
        </section>
      ))}
      <Dialog
        open={previewing}
        onClose={() => setPreviewing(false)}
        title={t.preview.title}
        className="pq-dialog"
      >
        {previewing ? <SlackPreview questions={current} dueOn={sampleDueOn()} /> : null}
      </Dialog>
      {guard?.(dirty)}
    </form>
  )
}

function LeaveGuard({ dirty }: { dirty: boolean }) {
  const blocker = useBlocker(dirty)
  useEffect(() => {
    if (!dirty) return
    const onLeave = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', onLeave)
    return () => window.removeEventListener('beforeunload', onLeave)
  }, [dirty])
  return (
    <AlertDialog
      open={blocker.state === 'blocked'}
      onOpenChange={(open) => {
        if (!open) blocker.reset?.()
      }}
      title={t.leave.title}
      text={t.leave.text}
      confirmLabel={t.leave.confirm}
      cancelLabel={t.leave.cancel}
      onConfirm={() => blocker.proceed?.()}
    />
  )
}

function LoadedQuestions() {
  const resource = useResource(loadExtraQuestions)
  return (
    <ResourceView resource={resource} loading={t.loading} shape="groups" error={t.failure}>
      {(state) => <QuestionsEditor initial={state} guard={(dirty) => <LeaveGuard dirty={dirty} />} />}
    </ResourceView>
  )
}

export function ProbationQuestionsPage() {
  const session = useSession()
  useEffect(() => {
    document.title = pageTitle(t.title)
  }, [])
  return (
    <>
      <header className="e-top">
        <nav aria-label={probationMessages.list.title} className="pp-crumb">
          <Link className="pp-crumb-link" to="/probation">
            {probationMessages.list.title}
          </Link>
          <CaretRight aria-hidden="true" />
          <span aria-current="page">{t.title}</span>
        </nav>
      </header>
      <div className="e-body">
        {session.roles.includes('people_team') ? (
          <LoadedQuestions />
        ) : (
          <EmptyState icon={ClipboardText} title={t.forbidden.title} text={t.forbidden.text} />
        )}
      </div>
    </>
  )
}
