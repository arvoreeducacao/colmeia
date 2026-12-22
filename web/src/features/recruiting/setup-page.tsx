import {
  CaretRight,
  ChatCircle,
  Check,
  CheckCircle,
  CurrencyCircleDollar,
  Exam,
  FileText,
  Handshake,
  type Icon,
  MagnifyingGlass,
  PhoneCall,
  Play,
  Plus,
  Trash,
  Users,
  XCircle,
} from '@phosphor-icons/react'
import { type ReactNode, useCallback, useEffect, useId, useRef, useState } from 'react'
import { Link, useParams } from 'react-router'
import { ApiError } from '../../api/fetch-json.js'
import { interpolate, plural } from '../../i18n/format.js'
import { useSession } from '../../session/session-context.js'
import { pageTitle } from '../../shell/page-header.js'
import { AllSaved } from '../../ui/all-saved.js'
import { Button, ButtonLink } from '../../ui/button.js'
import { Checkbox } from '../../ui/checkbox.js'
import { ChoiceGroup } from '../../ui/choice-group.js'
import { EmptyState } from '../../ui/empty-state.js'
import { Input } from '../../ui/input.js'
import { RadioGroup } from '../../ui/radio-group.js'
import { Select } from '../../ui/select.js'
import { setupTestSample } from './api/client.js'
import {
  type ApplicationQuestion,
  type FeedbackChannel,
  feedbackChannels,
  type MessageKind,
  messageKinds,
  type NewTrial,
  type OpeningSetup,
  type TrialKind,
  trialKinds,
  trialOfStage,
} from './api/schemas.js'
import { CandidateAnswersSection } from './candidate-answers.js'
import { formatPay } from './format.js'
import { OpeningGuidance } from './guidance.js'
import { MessageApprovalRows } from './message-approval.js'
import { messages } from './messages.js'
import { Actor } from './opening-page.js'
import { AgentMark, ExampleDataTag, LoadError, useRecruiting } from './recruiting-context.js'
import { useLoader } from './use-loader.js'
import { WritingChoice } from './writing-library-page.js'

const text = messages.setup

type Stage = OpeningSetup['stages'][number]
type Use = Stage['uses'][number]
type Approval = OpeningSetup['approvals'][number]

const useIcons: Record<Exclude<Use['kind'], 'note'>, Icon> = {
  profile: FileText,
  assessment: Exam,
  chat: ChatCircle,
  call: PhoneCall,
}

const approvalIcons: Record<Approval['kind'], Icon> = {
  reject_with_feedback: XCircle,
  internal_candidate: Users,
  pay_outside_range: CurrencyCircleDollar,
  offer: Handshake,
  other: CheckCircle,
}

export function changeValue(change: OpeningSetup['changes'][number]): string {
  return change.before === null ? change.after : `${change.before} → ${change.after}`
}

export function workplaceLine(workplace: OpeningSetup['profile']['workplace']): string {
  const place = [workplace.city, workplace.days].filter(Boolean).join(', ')
  return place ? `${text.workplace[workplace.mode]} · ${place}` : text.workplace[workplace.mode]
}

export function stagesSubtitle(setup: Pick<OpeningSetup, 'template' | 'draftChanges'>): string | null {
  const changes = setup.draftChanges ? plural(setup.draftChanges, text.withChanges) : null
  if (setup.template) {
    const base = interpolate(text.fromTemplate, { template: setup.template })
    return changes ? `${base}, ${changes}` : base
  }
  return changes
}

export const trialScores = [5, 6, 7, 8, 9] as const
export const defaultTrialScore = 7

export function trialChoices(stages: readonly Pick<Stage, 'id'>[]): {
  kinds: TrialKind[]
  after: string[]
} {
  if (stages.length < 2) return { kinds: [], after: [] }
  return {
    kinds: trialKinds.filter((kind) => !stages.some((stage) => stage.id === kind)),
    after: stages.slice(0, -1).map((stage) => stage.id),
  }
}

export function defaultTrialAfter(after: readonly string[]): string {
  return after.includes('conversation') ? 'conversation' : (after.at(-1) ?? '')
}

function TrialForm({
  stages,
  busy,
  onAdd,
  onCancel,
}: {
  stages: readonly Stage[]
  busy: boolean
  onAdd: (trial: NewTrial) => void
  onCancel: () => void
}) {
  const titleId = useId()
  const form = useRef<HTMLFormElement>(null)
  const choices = trialChoices(stages)
  const [kind, setKind] = useState<TrialKind>(choices.kinds[0] ?? 'sales_call')
  const [after, setAfter] = useState(() => defaultTrialAfter(choices.after))
  const [minScore, setMinScore] = useState<number>(defaultTrialScore)
  const names = new Map(stages.map((stage) => [stage.id, stage.name]))

  useEffect(() => {
    form.current?.querySelector<HTMLElement>('[role="radio"][tabindex="0"]')?.focus()
  }, [])

  return (
    <form
      ref={form}
      className="rc-trial-form"
      aria-labelledby={titleId}
      onSubmit={(event) => {
        event.preventDefault()
        onAdd({ kind, after, minScore })
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !event.defaultPrevented) onCancel()
      }}
    >
      <header className="rc-trial-head">
        <h3 id={titleId}>{text.trials.title}</h3>
        <p className="rc-setup-sub">{text.trials.note}</p>
      </header>
      <RadioGroup
        label={text.trials.kind}
        className="rc-trial-kinds"
        value={kind}
        disabled={busy}
        options={choices.kinds.map((value) => ({
          value,
          label: (
            <span className="rc-trial-kind">
              <b>{text.trials.kinds[value]}</b>
              <small>{text.trials.kindHints[value]}</small>
            </span>
          ),
        }))}
        onChange={setKind}
      />
      <div className="rc-trial-fields">
        <Select
          label={text.trials.after}
          size="sm"
          className="rc-trial-field"
          value={after}
          disabled={busy}
          options={choices.after.map((id) => ({ value: id, label: names.get(id) ?? id }))}
          onChange={setAfter}
        />
        <Select
          label={text.trials.minScore}
          size="sm"
          className="rc-trial-field"
          value={minScore}
          disabled={busy}
          options={trialScores.map((score) => ({
            value: score,
            label: interpolate(text.trials.score, { score }),
          }))}
          onChange={setMinScore}
        />
      </div>
      <div className="rc-trial-actions">
        <Button type="submit" variant="primary" disabled={busy}>
          {text.trials.confirm}
        </Button>
        <Button disabled={busy} onClick={onCancel}>
          {text.trials.cancel}
        </Button>
      </div>
    </form>
  )
}

function Uses({ uses }: { uses: readonly Use[] }) {
  if (uses.length === 0) return <span className="e-muted">—</span>
  return (
    <ul className="rc-uses">
      {uses.map((use) => {
        if (use.kind === 'note') {
          return (
            <li key={`note-${use.label}`} className="rc-use-note">
              {use.label}
            </li>
          )
        }
        const UseIcon = useIcons[use.kind]
        return (
          <li key={`${use.kind}-${use.label}`} className="rc-use">
            <UseIcon aria-hidden="true" />
            <span>
              <span className="e-visually-hidden">{text.useKinds[use.kind]}: </span>
              {use.label}
            </span>
          </li>
        )
      })}
    </ul>
  )
}

function PassRule({
  stage,
  disabled,
  onChange,
}: {
  stage: Stage
  disabled: boolean
  onChange: (rule: string) => void
}) {
  const selectId = useId()
  const { current, options } = stage.passRule
  if (options.length < 2) return <span className="rc-rule">{current}</span>
  return (
    <Select
      id={selectId}
      label={interpolate(text.passRuleFor, { stage: stage.name })}
      hideLabel
      size="sm"
      className="rc-select"
      value={current}
      disabled={disabled}
      options={options.map((option) => ({ value: option, label: option }))}
      onChange={onChange}
    />
  )
}

function Stages({
  setup,
  busy,
  adding,
  onAdding,
  onPassRule,
  onAddTrial,
  onRemoveTrial,
}: {
  setup: OpeningSetup
  busy: boolean
  adding: boolean
  onAdding: (adding: boolean) => void
  onPassRule: (stageId: string, rule: string) => void
  onAddTrial: (trial: NewTrial) => void
  onRemoveTrial: (kind: TrialKind) => void
}) {
  const titleId = useId()
  const addFoot = useRef<HTMLDivElement>(null)
  const wasAdding = useRef(adding)
  const subtitle = stagesSubtitle(setup)
  const canAdd = trialChoices(setup.stages).kinds.length > 0

  useEffect(() => {
    if (wasAdding.current && !adding) addFoot.current?.querySelector('button')?.focus()
    wasAdding.current = adding
  }, [adding])

  return (
    <section className="rc-setup-section" aria-labelledby={titleId}>
      <header className="rc-setup-head">
        <h2 id={titleId}>{text.stages}</h2>
        {subtitle ? <p className="rc-setup-sub">{subtitle}</p> : null}
      </header>
      <table className="e-tbl rc-setup-stages" aria-labelledby={titleId}>
        <thead>
          <tr>
            <th scope="col">
              <span className="e-visually-hidden">{text.columns.order}</span>
            </th>
            <th scope="col">{text.columns.stage}</th>
            <th scope="col">{text.columns.actor}</th>
            <th scope="col">{text.columns.uses}</th>
            <th scope="col">{text.columns.passRule}</th>
          </tr>
        </thead>
        <tbody>
          {setup.stages.map((stage, index) => (
            <tr key={stage.id}>
              <td className="rc-setup-order">
                <span className="rc-setup-n">{index + 1}</span>
              </td>
              <td className="rc-setup-stage-cell" data-label={text.columns.stage}>
                <b className="rc-setup-stage-title">{stage.name}</b>
                {stage.detail ? <small className="rc-setup-stage-detail">{stage.detail}</small> : null}
                <RemoveTrial stage={stage} busy={busy} onRemove={onRemoveTrial} />
              </td>
              <td data-label={text.columns.actor}>
                <Actor actor={stage.actor} />
              </td>
              <td data-label={text.columns.uses}>
                <Uses uses={stage.uses} />
              </td>
              <td data-label={text.columns.passRule}>
                <PassRule stage={stage} disabled={busy} onChange={(rule) => onPassRule(stage.id, rule)} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {adding && canAdd ? (
        <TrialForm stages={setup.stages} busy={busy} onAdd={onAddTrial} onCancel={() => onAdding(false)} />
      ) : canAdd ? (
        <div ref={addFoot} className="rc-trial-foot">
          <Button size="sm" disabled={busy} onClick={() => onAdding(true)}>
            <Plus aria-hidden="true" />
            {text.trials.add}
          </Button>
        </div>
      ) : null}
    </section>
  )
}

function RemoveTrial({
  stage,
  busy,
  onRemove,
}: {
  stage: Stage
  busy: boolean
  onRemove: (kind: TrialKind) => void
}) {
  const kind = trialOfStage(stage.id)
  if (!kind) return null
  return (
    <Button
      size="sm"
      variant="quiet"
      className="rc-trial-remove"
      aria-label={interpolate(text.trials.removeLabel, { stage: stage.name })}
      disabled={busy}
      onClick={() => onRemove(kind)}
    >
      <Trash aria-hidden="true" />
      {text.trials.remove}
    </Button>
  )
}

function Approvals({ approvals }: { approvals: readonly Approval[] }) {
  const titleId = useId()
  return (
    <section className="rc-setup-section" aria-labelledby={titleId}>
      <header className="rc-setup-head">
        <h2 id={titleId}>{text.approvals}</h2>
        <p className="rc-setup-sub">{text.approvalsSub}</p>
      </header>
      {approvals.length === 0 ? (
        <p className="e-muted">{text.noApprovals}</p>
      ) : (
        <ul className="rc-approvals">
          {approvals.map((approval) => {
            const ApprovalIcon = approvalIcons[approval.kind]
            return (
              <li key={approval.id} className="e-chip e-chip-line rc-approval">
                <ApprovalIcon aria-hidden="true" />
                {approval.label}
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

function FeedbackChannelChoice({
  channel,
  busy,
  onChange,
}: {
  channel: FeedbackChannel
  busy: boolean
  onChange: (channel: FeedbackChannel) => void
}) {
  const titleId = useId()
  return (
    <section className="rc-setup-section" aria-labelledby={titleId}>
      <header className="rc-setup-head">
        <h2 id={titleId}>{text.feedback.title}</h2>
        <p className="rc-setup-sub">{text.feedback.sub}</p>
      </header>
      <RadioGroup
        label={text.feedback.label}
        hideLabel
        className="rc-feedback-channels"
        value={channel}
        disabled={busy}
        hint={text.feedback.window}
        options={feedbackChannels.map((value) => ({
          value,
          label: (
            <span className="rc-feedback-channel">
              <b className="rc-feedback-channel-name">{text.feedback.channels[value]}</b>
              <small className="rc-feedback-channel-hint">{text.feedback.hints[value]}</small>
            </span>
          ),
        }))}
        onChange={onChange}
      />
    </section>
  )
}

export type QuestionDraft = { id: string; text: string; options: string; required: boolean }

export const maxQuestions = 10

export function toQuestionDrafts(questions: readonly ApplicationQuestion[]): QuestionDraft[] {
  return questions.map((question) => ({ ...question, options: question.options.join(', ') }))
}

export function fromQuestionDrafts(drafts: readonly QuestionDraft[]): ApplicationQuestion[] {
  return drafts.flatMap((draft) => {
    const textValue = draft.text.trim()
    if (!textValue) return []
    const options = [
      ...new Set(
        draft.options
          .split(',')
          .map((option) => option.trim())
          .filter(Boolean),
      ),
    ]
    return [{ id: draft.id, text: textValue, options, required: draft.required }]
  })
}

const newQuestionId = () => `q-${Math.random().toString(36).slice(2, 10)}`

function QuestionsEditor({
  questions,
  busy,
  onSave,
}: {
  questions: readonly ApplicationQuestion[]
  busy: boolean
  onSave: (questions: ApplicationQuestion[]) => void
}) {
  const titleId = useId()
  const [drafts, setDrafts] = useState(() => toQuestionDrafts(questions))
  useEffect(() => setDrafts(toQuestionDrafts(questions)), [questions])
  const next = fromQuestionDrafts(drafts)
  const changed = JSON.stringify(next) !== JSON.stringify(questions)
  const change = (index: number, patch: Partial<QuestionDraft>) =>
    setDrafts((prev) => prev.map((draft, at) => (at === index ? { ...draft, ...patch } : draft)))
  return (
    <section className="rc-setup-section" aria-labelledby={titleId}>
      <header className="rc-setup-head">
        <h2 id={titleId}>{text.questions.title}</h2>
        <p className="rc-setup-sub">{text.questions.sub}</p>
      </header>
      {drafts.length === 0 ? <p className="rc-setup-sub">{text.questions.empty}</p> : null}
      {drafts.length > 0 ? (
        <ol className="rc-form-questions">
          {drafts.map((draft, index) => (
            <li key={draft.id} className="rc-form-question">
              <label className="rc-form-question-label" htmlFor={`${titleId}-${draft.id}-text`}>
                {interpolate(text.questions.question, { n: index + 1 })}
              </label>
              <Input
                id={`${titleId}-${draft.id}-text`}
                maxLength={300}
                value={draft.text}
                disabled={busy}
                onChange={(event) => change(index, { text: event.target.value })}
              />
              <label className="rc-form-question-label" htmlFor={`${titleId}-${draft.id}-options`}>
                {text.questions.options}
              </label>
              <Input
                id={`${titleId}-${draft.id}-options`}
                aria-describedby={`${titleId}-${draft.id}-hint`}
                value={draft.options}
                disabled={busy}
                onChange={(event) => change(index, { options: event.target.value })}
              />
              <p id={`${titleId}-${draft.id}-hint`} className="rc-setup-sub">
                {text.questions.optionsHint}
              </p>
              <div className="rc-form-question-foot">
                <Checkbox
                  checked={draft.required}
                  disabled={busy}
                  onChange={(required) => change(index, { required })}
                >
                  {text.questions.required}
                </Checkbox>
                <Button
                  variant="quiet"
                  disabled={busy}
                  onClick={() => setDrafts((prev) => prev.filter((_, at) => at !== index))}
                >
                  {text.questions.remove}
                </Button>
              </div>
            </li>
          ))}
        </ol>
      ) : null}
      <div className="rc-form-questions-actions">
        <Button
          disabled={busy || drafts.length >= maxQuestions}
          title={
            drafts.length >= maxQuestions
              ? interpolate(text.questions.limit, { max: maxQuestions })
              : undefined
          }
          onClick={() =>
            setDrafts((prev) => [...prev, { id: newQuestionId(), text: '', options: '', required: false }])
          }
        >
          <Plus aria-hidden="true" />
          {text.questions.add}
        </Button>
        {changed || busy ? (
          <Button variant="primary" disabled={busy} onClick={() => onSave(next)}>
            {text.questions.save}
          </Button>
        ) : (
          <AllSaved />
        )}
      </div>
    </section>
  )
}

function MessageApprovalChoice({
  approval,
  editable,
  busy,
  onChange,
}: {
  approval: OpeningSetup['messageApproval']
  editable: readonly MessageKind[]
  busy: boolean
  onChange: (kind: MessageKind, required: boolean | null) => void
}) {
  const titleId = useId()
  return (
    <section className="rc-setup-section" aria-labelledby={titleId}>
      <header className="rc-setup-head">
        <h2 id={titleId}>{messages.messageApproval.title}</h2>
        <p className="rc-setup-sub">{messages.messageApproval.openingSub}</p>
      </header>
      <MessageApprovalRows
        approval={approval.now}
        standard={approval.standard}
        editable={editable}
        busy={busy}
        onChange={(kind, required) => onChange(kind, required === approval.standard[kind] ? null : required)}
      />
    </section>
  )
}

function ListingChoice({
  listed,
  busy,
  onChange,
}: {
  listed: boolean
  busy: boolean
  onChange: (listed: boolean) => void
}) {
  const titleId = useId()
  return (
    <section className="rc-setup-section" aria-labelledby={titleId}>
      <header className="rc-setup-head">
        <h2 id={titleId}>{text.listing.title}</h2>
      </header>
      <ChoiceGroup
        label={text.listing.title}
        className="rc-listing-choice"
        choices={[
          { id: 'listed', label: text.listing.listed },
          { id: 'unlisted', label: text.listing.unlisted },
        ]}
        value={listed ? 'listed' : 'unlisted'}
        onChange={(value) => {
          if (!busy) onChange(value === 'listed')
        }}
      />
      {listed ? null : <p className="rc-setup-sub">{text.listing.unlistedHint}</p>}
    </section>
  )
}

function Profile({ profile }: { profile: OpeningSetup['profile'] }) {
  const titleId = useId()
  return (
    <section className="rc-box" aria-labelledby={titleId}>
      <h2 id={titleId} className="rc-box-title">
        {text.profile}
      </h2>
      {profile.skills.length > 0 ? (
        <ul className="rc-skill-list">
          {profile.skills.map((skill) => (
            <li key={skill}>
              <Check aria-hidden="true" />
              <span>{skill}</span>
            </li>
          ))}
        </ul>
      ) : null}
      <dl className="rc-kv">
        <div className="rc-kv-row">
          <dt>{text.pay}</dt>
          <dd>{profile.pay ? formatPay(profile.pay) : text.payOpen}</dd>
        </div>
        <div className="rc-kv-row">
          <dt>{text.where}</dt>
          <dd>{workplaceLine(profile.workplace)}</dd>
        </div>
      </dl>
    </section>
  )
}

function TestBox({ test, hasDraft }: { test: OpeningSetup['test']; hasDraft: boolean }) {
  const titleId = useId()
  if (!test) {
    if (!hasDraft) return null
    return (
      <section className="rc-box" aria-labelledby={titleId}>
        <h2 id={titleId} className="rc-box-title">
          {text.test.idleTitle}
        </h2>
        <p className="rc-box-note">{interpolate(text.test.idle, { count: setupTestSample })}</p>
      </section>
    )
  }
  const running = test.done < test.total
  return (
    <section className="rc-box" aria-labelledby={titleId}>
      <h2 id={titleId} className="rc-box-title">
        {running ? <AgentMark /> : null}
        {running ? text.test.running : text.test.done}
      </h2>
      <div
        className="rc-meter"
        role="progressbar"
        aria-labelledby={titleId}
        aria-valuemin={0}
        aria-valuemax={test.total}
        aria-valuenow={test.done}
      >
        <i style={{ width: `${test.total > 0 ? Math.round((test.done / test.total) * 100) : 0}%` }} />
      </div>
      <p className="rc-box-note">{interpolate(text.test.progress, { done: test.done, total: test.total })}</p>
      <dl className="rc-kv rc-kv-strong">
        {test.results.map((result) => (
          <div key={result.label} className="rc-kv-row">
            <dt>{result.label}</dt>
            <dd className="e-num">
              {result.before === result.after ? result.after : `${result.before} → ${result.after}`}
            </dd>
          </div>
        ))}
        <div className="rc-kv-row">
          <dt>{text.test.flipped}</dt>
          <dd className="e-num">{test.flipped}</dd>
        </div>
      </dl>
    </section>
  )
}

function Changes({ changes }: { changes: OpeningSetup['changes'] }) {
  const titleId = useId()
  if (changes.length === 0) return null
  return (
    <section className="rc-box" aria-labelledby={titleId}>
      <h2 id={titleId} className="rc-box-title">
        {text.changes}
      </h2>
      <dl className="rc-kv rc-kv-strong">
        {changes.map((change) => (
          <div key={change.label} className="rc-kv-row">
            <dt>{change.label}</dt>
            <dd className="e-num">{changeValue(change)}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

export type SetupOutcome =
  | 'published'
  | 'tested'
  | 'trialAdded'
  | 'trialRemoved'
  | 'feedbackChannel'
  | 'questions'
  | 'listed'
  | 'unlisted'
  | 'messageApproval'
  | 'writingAssessment'

export function SetupView({
  setup,
  busy = false,
  failed = false,
  failure = null,
  outcome = null,
  initialConfirming = false,
  guidance = null,
  initialAdding = false,
  onPassRule,
  onTest,
  onPublish,
  onAddTrial = () => {},
  onRemoveTrial = () => {},
  onFeedbackChannel = () => {},
  onListing,
  onMessageApproval,
  approvalKinds = messageKinds,
  onQuestions,
  writing = null,
}: {
  setup: OpeningSetup
  busy?: boolean
  failed?: boolean
  failure?: string | null
  outcome?: SetupOutcome | null
  initialConfirming?: boolean
  guidance?: ReactNode
  initialAdding?: boolean
  onPassRule: (stageId: string, rule: string) => void
  onTest: () => void
  onPublish: () => void
  onAddTrial?: (trial: NewTrial) => void
  onRemoveTrial?: (kind: TrialKind) => void
  onFeedbackChannel?: (channel: FeedbackChannel) => void
  onListing?: (listed: boolean) => void
  onMessageApproval?: (kind: MessageKind, required: boolean | null) => void
  approvalKinds?: readonly MessageKind[]
  onQuestions?: (questions: ApplicationQuestion[]) => void
  writing?: ReactNode
}) {
  const [confirming, setConfirming] = useState(initialConfirming)
  const [adding, setAdding] = useState(initialAdding)

  useEffect(() => {
    if (outcome === 'trialAdded') setAdding(false)
  }, [outcome])
  const changes = setup.draftChanges ?? 0
  const hasDraft = changes > 0

  return (
    <>
      <header className="e-top">
        <nav aria-label={messages.opening.breadcrumb} className="rc-crumb">
          <Link className="rc-crumb-link" to="/openings">
            {messages.openings.title}
          </Link>
          <CaretRight aria-hidden="true" />
          <Link className="rc-crumb-link" to={`/openings/${setup.openingId}`}>
            {setup.title}
          </Link>
          <CaretRight aria-hidden="true" />
          <span aria-current="page">{messages.opening.howItRuns}</span>
        </nav>
        <ExampleDataTag />
        <div className="e-top-actions">
          <span className="rc-draft-state">
            {hasDraft ? plural(changes, text.draftState) : text.published}
          </span>
          <Button disabled={!hasDraft || busy} onClick={onTest}>
            <Play aria-hidden="true" />
            {interpolate(text.testAction, { count: setupTestSample })}
          </Button>
          <Button variant="primary" disabled={!hasDraft || busy} onClick={() => setConfirming(true)}>
            {text.publish}
          </Button>
        </div>
      </header>
      <h1 className="e-visually-hidden">
        {messages.opening.howItRuns}: {setup.title}
      </h1>
      {confirming && hasDraft ? (
        <fieldset className="rc-confirm rc-confirm-bar">
          <legend className="rc-confirm-text">{plural(changes, text.confirmPublish)}</legend>
          <Button
            variant="primary"
            disabled={busy}
            onClick={() => {
              setConfirming(false)
              onPublish()
            }}
          >
            {messages.application.confirm}
          </Button>
          <Button disabled={busy} onClick={() => setConfirming(false)}>
            {messages.application.cancel}
          </Button>
        </fieldset>
      ) : null}
      {failed ? (
        <p className="rc-error rc-error-bar" role="alert">
          {failure ?? messages.actionFailed}
        </p>
      ) : null}
      <p className="rc-outcome-bar" role="status">
        {outcome ? text.outcome[outcome] : ''}
      </p>
      <div className="rc-setup">
        <div className="rc-setup-main">
          <Stages
            setup={setup}
            busy={busy}
            adding={adding}
            onAdding={setAdding}
            onPassRule={onPassRule}
            onAddTrial={onAddTrial}
            onRemoveTrial={onRemoveTrial}
          />
          {writing}
          <Approvals approvals={setup.approvals} />
          {onMessageApproval ? (
            <MessageApprovalChoice
              approval={setup.messageApproval}
              editable={approvalKinds}
              busy={busy}
              onChange={onMessageApproval}
            />
          ) : null}
          <FeedbackChannelChoice channel={setup.feedbackChannel} busy={busy} onChange={onFeedbackChannel} />
          {onQuestions ? (
            <QuestionsEditor questions={setup.questions} busy={busy} onSave={onQuestions} />
          ) : null}
          {onListing ? <ListingChoice listed={setup.listed} busy={busy} onChange={onListing} /> : null}
          {guidance}
        </div>
        <aside className="rc-setup-side" aria-label={text.sideLabel}>
          <Profile profile={setup.profile} />
          <TestBox test={setup.test} hasDraft={hasDraft} />
          <Changes changes={setup.changes} />
        </aside>
      </div>
    </>
  )
}

const stageBones = ['first', 'second', 'third', 'fourth', 'fifth'] as const
const sideBones = ['profile', 'test', 'changes'] as const

export function SetupLoading() {
  return (
    <>
      <header className="e-top">
        <nav aria-label={messages.opening.breadcrumb} className="rc-crumb">
          <Link className="rc-crumb-link" to="/openings">
            {messages.openings.title}
          </Link>
          <CaretRight aria-hidden="true" />
          <i className="sk-bone rc-bone-crumb" aria-hidden="true" />
          <CaretRight aria-hidden="true" />
          <span aria-current="page">{messages.opening.howItRuns}</span>
        </nav>
        <ExampleDataTag />
        <div className="e-top-actions">
          <i className="sk-bone rc-bone-draft" aria-hidden="true" />
          <Button disabled>
            <Play aria-hidden="true" />
            {interpolate(text.testAction, { count: setupTestSample })}
          </Button>
          <Button variant="primary" disabled>
            {text.publish}
          </Button>
        </div>
      </header>
      <div className="rc-setup rc-setup-loading" role="status" aria-busy="true">
        <span className="e-visually-hidden">{messages.loading}</span>
        <div className="rc-setup-main" aria-hidden="true">
          <section className="rc-setup-section">
            <header className="rc-setup-head">
              <h2>{text.stages}</h2>
            </header>
            <table className="e-tbl rc-setup-stages">
              <thead>
                <tr>
                  <th scope="col" />
                  <th scope="col">{text.columns.stage}</th>
                  <th scope="col">{text.columns.actor}</th>
                  <th scope="col">{text.columns.uses}</th>
                  <th scope="col">{text.columns.passRule}</th>
                </tr>
              </thead>
              <tbody>
                {stageBones.map((row) => (
                  <tr key={row}>
                    <td className="rc-setup-order">
                      <i className="sk-bone sk-round rc-bone-order" />
                    </td>
                    <td className="rc-setup-stage-cell" data-label={text.columns.stage}>
                      <i className="sk-bone rc-bone-title" />
                      <i className="sk-bone rc-bone-meta" />
                    </td>
                    <td data-label={text.columns.actor}>
                      <i className="sk-bone rc-bone-actor" />
                    </td>
                    <td data-label={text.columns.uses}>
                      <i className="sk-bone rc-bone-title" />
                      <i className="sk-bone rc-bone-meta" />
                    </td>
                    <td data-label={text.columns.passRule}>
                      <i className="sk-bone rc-bone-select" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </div>
        <div className="rc-setup-side" aria-hidden="true">
          {sideBones.map((box) => (
            <div key={box} className="rc-box">
              <i className="sk-bone rc-bone-box-title" />
              <i className="sk-bone rc-bone-text" />
              <i className="sk-bone rc-bone-text short" />
            </div>
          ))}
        </div>
      </div>
    </>
  )
}

function NotFoundSetup() {
  return (
    <div className="e-body">
      <EmptyState
        icon={MagnifyingGlass}
        title={messages.opening.notFound.title}
        text={messages.opening.notFound.text}
        action={<ButtonLink to="/openings">{messages.opening.backToOpenings}</ButtonLink>}
      />
    </div>
  )
}

export function SetupPage() {
  const { openingId = '' } = useParams()
  const { client } = useRecruiting()
  const session = useSession()
  const load = useCallback(() => client.getOpeningSetup(openingId), [client, openingId])
  const { state, reload, replace } = useLoader(load)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const [outcome, setOutcome] = useState<SetupOutcome | null>(null)
  const title = state.status === 'ready' ? `${messages.opening.howItRuns} · ${state.data.title}` : null

  useEffect(() => {
    if (title) document.title = pageTitle(title)
  }, [title])

  if (state.status === 'loading') return <SetupLoading />
  if (state.status === 'error') {
    if (state.error instanceof ApiError && state.error.status === 404) return <NotFoundSetup />
    return <LoadError onRetry={reload} />
  }

  const peopleTeam = session.roles.some((role) => role === 'people_team' || role === 'admin')

  const run = (
    send: () => Promise<OpeningSetup>,
    done: SetupOutcome | null,
    onConflict: string | null = null,
  ) => {
    setBusy(true)
    setFailed(false)
    setFailure(null)
    setOutcome(null)
    send().then(
      (next) => {
        replace(next)
        setOutcome(done)
        setBusy(false)
      },
      (error: unknown) => {
        setFailure(error instanceof ApiError && error.status === 409 ? onConflict : null)
        setFailed(true)
        setBusy(false)
      },
    )
  }

  return (
    <SetupView
      setup={state.data}
      busy={busy}
      failed={failed}
      failure={failure}
      outcome={outcome}
      guidance={
        <>
          <OpeningGuidance />
          {peopleTeam ? <CandidateAnswersSection /> : null}
        </>
      }
      onPassRule={(stageId, rule) => run(() => client.setPassRule(openingId, stageId, rule), null)}
      onTest={() => run(() => client.testOpeningSetup(openingId, setupTestSample), 'tested')}
      onPublish={() => run(() => client.publishOpeningSetup(openingId), 'published')}
      onAddTrial={(trial) =>
        run(() => client.addTrial(openingId, trial), 'trialAdded', text.trials.duplicate)
      }
      onRemoveTrial={(kind) =>
        run(() => client.removeTrial(openingId, kind), 'trialRemoved', text.trials.stillRunning)
      }
      onFeedbackChannel={(channel) =>
        run(() => client.setFeedbackChannel(openingId, channel), 'feedbackChannel')
      }
      approvalKinds={peopleTeam ? messageKinds : ['outreach']}
      onMessageApproval={(kind, required) =>
        run(() => client.setMessageApproval(openingId, kind, required), 'messageApproval')
      }
      onListing={
        peopleTeam
          ? (listed) => run(() => client.setListing(openingId, listed), listed ? 'listed' : 'unlisted')
          : undefined
      }
      writing={
        <WritingChoice
          current={state.data.writingAssessmentId}
          busy={busy}
          onChange={(assessmentId) =>
            run(() => client.setWritingAssessment(openingId, assessmentId), 'writingAssessment')
          }
        />
      }
      onQuestions={
        peopleTeam
          ? (questions) => run(() => client.setQuestions(openingId, questions), 'questions')
          : undefined
      }
    />
  )
}
