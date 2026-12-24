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
  type QuestionGroup,
  type QuestionPart,
  type QuestionsState,
  removeLeaderQuestions,
  saveQuestionDraft,
} from './probation-api.js'
import { probationMessages } from './probation-messages.js'

const t = probationMessages.questions
const maxQuestions = 10

const dayText = (at: string) =>
  new Date(at).toLocaleDateString('pt-BR', {
    day: 'numeric',
    month: 'long',
    timeZone: 'America/Sao_Paulo',
  })

const questionsOf = (part: QuestionPart) => part.draft?.questions ?? part.questions
const rowsOf = (part: QuestionPart) => questionsOf(part).map((text) => newRow('text', text))
const same = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((text, at) => text === b[at])
const tooShort = (rows: readonly QuestionRow[]) => rows.some((row) => row.text.trim().length < 3)
const leaderIncluded = ({ approvedAt, draft }: QuestionPart) =>
  approvedAt !== null || draft?.suggested === false

function stateText({ approvedAt, draft }: QuestionPart, dirty = false): string {
  if (draft?.suggested && !dirty) return t.state.suggested
  if (draft || dirty || !approvedAt) return t.state.draft
  return interpolate(t.state.approved, { date: dayText(approvedAt) })
}

function State({ part, dirty = false }: { part: QuestionPart; dirty?: boolean }) {
  return (
    <span className="pq-state">
      {dirty || part.draft ? <StatusDot status="warn" /> : null}
      {stateText(part, dirty)}
    </span>
  )
}

export function QuestionsLineView({ state }: { state: QuestionsState | null }) {
  const person = state?.person
  const quiet = person !== undefined && person.draft === null
  return (
    <section className={quiet ? 'pq-line is-quiet' : 'pq-line'} aria-labelledby="pq-line-title">
      <div className="pq-line-text">
        <h3 className="pq-line-title" id="pq-line-title">
          {t.title}
        </h3>
        {person?.approvedAt ? (
          <State part={person} />
        ) : person ? (
          <span className="pq-state">
            <StatusDot status="warn" />
            {t.state.held}
          </span>
        ) : null}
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

export function SlackPreview({
  questions,
  groups,
  dueOn,
}: {
  questions: ExtraQuestions
  groups: readonly QuestionGroup[]
  dueOn: string
}) {
  const [day, setDay] = useState<'45' | '90'>('90')
  const { person, leader } = t.preview.names
  const last = day === '90'
  const opening: Record<QuestionGroup, string> = {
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
      {groups.includes('leader') ? null : <p className="pq-group-text">{t.preview.leaderOff}</p>}
    </div>
  )
}

export function confirmText(
  group: QuestionGroup,
  { approvedAt }: QuestionPart,
  leader: { included: boolean; approvedAt: string | null },
): string {
  const text = approvedAt ? t.confirm.again : t.confirm[group].first
  if (group === 'leader') return text
  const gets = leader.approvedAt ? 'yes' : leader.included ? 'waiting' : 'no'
  return `${text} ${t.confirm.leaderGets[gets]}`
}

function noteOf(group: QuestionGroup, { approvedAt, draft }: QuestionPart, dirty: boolean): string {
  if (!approvedAt) return t.groups[group].first
  return draft || dirty ? interpolate(t.note.again, { date: dayText(approvedAt) }) : t.note.approved
}

export type QuestionActions = {
  save: typeof saveQuestionDraft
  approve: typeof approveQuestions
  remove: typeof removeLeaderQuestions
}

const serverActions: QuestionActions = {
  save: saveQuestionDraft,
  approve: approveQuestions,
  remove: removeLeaderQuestions,
}

type Work = 'idle' | 'saving' | 'saved' | 'approving' | 'removing' | 'failed'

function QuestionPartForm({
  group,
  part,
  rows,
  main,
  leader,
  actions,
  onRows,
  onState,
  onRemoved,
}: {
  group: QuestionGroup
  part: QuestionPart
  rows: QuestionRow[]
  main: boolean
  leader: { included: boolean; approvedAt: string | null }
  actions: QuestionActions
  onRows: (rows: QuestionRow[]) => void
  onState: (state: QuestionsState) => void
  onRemoved?: () => void
}) {
  const [work, setWork] = useState<Work>('idle')
  const [checked, setChecked] = useState(false)
  const [asking, setAsking] = useState<'approve' | 'remove' | null>(null)
  const form = useRef<HTMLFormElement>(null)
  const current = rows.map((row) => row.text.trim())
  const dirty = !same(current, questionsOf(part))
  const waiting = dirty || part.draft !== null
  const busy = work === 'saving' || work === 'approving' || work === 'removing'

  const valid = () => {
    setChecked(true)
    if (!tooShort(rows)) return true
    requestAnimationFrame(() =>
      [...(form.current?.querySelectorAll('textarea') ?? [])]
        .find((field) => field.value.trim().length < 3)
        ?.focus(),
    )
    return false
  }
  const run = async (kind: 'saving' | 'approving' | 'removing') => {
    setWork(kind)
    try {
      if (kind === 'removing') {
        onState(await actions.remove())
        onRemoved?.()
        return
      }
      onState(await (kind === 'saving' ? actions.save : actions.approve)(group, current))
      setChecked(false)
      setAsking(null)
      setWork(kind === 'saving' ? 'saved' : 'idle')
    } catch {
      setWork('failed')
    }
  }
  const ask = (next: 'approve' | 'remove') => (open: boolean) => {
    if (open && next === 'approve' && !valid()) return
    setAsking(open ? next : null)
    if (work === 'failed') setWork('idle')
  }
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (dirty && !busy && valid()) void run('saving')
  }
  const status = work === 'failed' && !asking ? t.failed : work === 'saved' && !dirty ? t.saved : null

  return (
    <form ref={form} className="pq-group" aria-labelledby={`pq-${group}`} noValidate onSubmit={submit}>
      <div className="pq-group-head">
        <div>
          <h3 className="pq-group-title" id={`pq-${group}`}>
            {t.groups[group].title}
          </h3>
          <State part={part} dirty={dirty} />
          <p className="pq-group-text">{noteOf(group, part, dirty)}</p>
          <p className="pq-group-text">{t.groups[group].text}</p>
        </div>
      </div>
      <div className="pq-group-body">
        {rows.length === 0 ? <p className="pq-group-text">{t.groups[group].empty}</p> : null}
        <QuestionRows
          hideLegend
          legend={t.groups[group].title}
          rows={rows}
          max={maxQuestions}
          error={checked && tooShort(rows) ? t.problem : undefined}
          onChange={(next) => {
            onRows(next)
            if (work === 'saved' || work === 'failed') setWork('idle')
          }}
        />
        <p className={work === 'failed' ? 'pq-status is-error' : 'pq-status'} role="status">
          {status}
        </p>
        <div className="pq-group-actions">
          {onRemoved ? (
            <ConfirmPopover
              open={asking === 'remove'}
              onOpenChange={ask('remove')}
              trigger={
                <Button variant="quiet" disabled={busy}>
                  {t.remove.open}
                </Button>
              }
              title={t.remove.title}
              text={t.remove.text}
              confirmLabel={t.remove.confirm}
              cancelLabel={t.remove.cancel}
              busy={work === 'removing'}
              error={work === 'failed' ? t.failed : null}
              onConfirm={() =>
                part.approvedAt || !part.draft?.suggested ? void run('removing') : onRemoved()
              }
            />
          ) : null}
          {dirty ? (
            <Button type="submit" disabled={busy}>
              {work === 'saving' ? t.saving : t.save}
            </Button>
          ) : null}
          {waiting ? (
            <ConfirmPopover
              open={asking === 'approve'}
              onOpenChange={ask('approve')}
              trigger={
                <Button variant={main ? 'primary' : 'default'} disabled={busy}>
                  {t.approve}
                </Button>
              }
              title={t.confirm[group].title}
              text={confirmText(group, part, leader)}
              confirmLabel={work === 'approving' ? t.approving : t.confirm.confirm}
              cancelLabel={t.confirm.cancel}
              busy={work === 'approving'}
              error={work === 'failed' ? t.failed : null}
              onConfirm={() => void run('approving')}
            />
          ) : null}
        </div>
      </div>
    </form>
  )
}

export function QuestionsEditor({
  initial,
  actions = serverActions,
  guard,
}: {
  initial: QuestionsState
  actions?: QuestionActions
  guard?: (dirty: boolean) => ReactNode
}) {
  const [state, setState] = useState(initial)
  const [person, setPerson] = useState(() => rowsOf(initial.person))
  const [leader, setLeader] = useState(() => rowsOf(initial.leader))
  const [included, setIncluded] = useState(() => leaderIncluded(initial.leader))
  const [previewing, setPreviewing] = useState(false)
  const current: ExtraQuestions = {
    person: person.map((row) => row.text.trim()),
    leader: leader.map((row) => row.text.trim()),
  }
  const personDirty = !same(current.person, questionsOf(state.person))
  const dirty = personDirty || (included && !same(current.leader, questionsOf(state.leader)))
  const leaderPart = { included, approvedAt: state.leader.approvedAt }
  const personWaiting = personDirty || state.person.draft !== null

  return (
    <div className="e-model pq">
      <ModelHead
        title={t.title}
        summary={t.summary}
        actions={<Button onClick={() => setPreviewing(true)}>{t.preview.open}</Button>}
      />
      <QuestionPartForm
        group="person"
        part={state.person}
        rows={person}
        main
        leader={leaderPart}
        actions={actions}
        onRows={setPerson}
        onState={setState}
      />
      {included ? (
        <QuestionPartForm
          group="leader"
          part={state.leader}
          rows={leader}
          main={!personWaiting}
          leader={leaderPart}
          actions={actions}
          onRows={setLeader}
          onState={(next) => setState(next)}
          onRemoved={() => setIncluded(false)}
        />
      ) : (
        <section className="pq-group-head pq-off" aria-labelledby="pq-leader-off">
          <div>
            <h3 className="pq-group-title" id="pq-leader-off">
              {t.leaderOff.title}
            </h3>
            <p className="pq-group-text">{t.leaderOff.text}</p>
          </div>
          <div className="pq-group-actions">
            <Button
              onClick={() => {
                setLeader(rowsOf(state.leader))
                setIncluded(true)
              }}
            >
              {t.leaderOff.include}
            </Button>
          </div>
        </section>
      )}
      <Dialog
        open={previewing}
        onClose={() => setPreviewing(false)}
        title={t.preview.title}
        className="pq-dialog"
      >
        {previewing ? (
          <SlackPreview
            questions={current}
            groups={included ? ['person', 'leader'] : ['person']}
            dueOn={sampleDueOn()}
          />
        ) : null}
      </Dialog>
      {guard?.(dirty)}
    </div>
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
    <ResourceView resource={resource} loading={t.loading} shape="sections" heading rows={2} error={t.failure}>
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
