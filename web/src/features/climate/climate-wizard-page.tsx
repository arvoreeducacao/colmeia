import {
  ArrowLeft,
  ArrowsClockwise,
  CaretRight,
  Check,
  Command,
  EnvelopeSimple,
  Eye,
  KeyReturn,
  ListChecks,
  LockSimple,
  PencilSimple,
  SlackLogo,
  UsersThree,
  X,
} from '@phosphor-icons/react'
import {
  type CSSProperties,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import type { Question, SurveyKind } from '../../../../src/pulse/model.js'
import { pulseText, scaleHint } from '../../../../src/pulse/slack.js'
import { useResource } from '../../api/use-resource.js'
import { interpolate, plural } from '../../i18n/format.js'
import { useSession } from '../../session/session-context.js'
import { pageTitle } from '../../shell/page-header.js'
import { useAutoGrow } from '../../ui/auto-grow.js'
import { Button } from '../../ui/button.js'
import { Checkbox } from '../../ui/checkbox.js'
import { ChoiceGroup } from '../../ui/choice-group.js'
import { DatePicker } from '../../ui/date-picker.js'
import { EmptyState } from '../../ui/empty-state.js'
import { ResourceView } from '../../ui/resource-view.js'
import { AiMark } from './ai-mark.js'
import {
  ClimateRequestError,
  coveredTeams,
  createSurvey,
  isForbidden,
  loadOrganization,
  loadSurvey,
  loadSurveys,
  type Organization,
  openSurvey,
  proposeQuestion,
  proposeSurvey,
  type SurveySummary,
  type TeamOption,
  toggleTeam,
  updateSurvey,
} from './climate-api.js'
import { climateMessages } from './climate-messages.js'
import {
  addQuestion,
  audienceSize,
  dateSpan,
  dayMonth,
  firstMessage,
  messageCount,
  minutesToAnswer,
  type QuestionGroup,
  questionsOf,
  removeQuestion,
  replaceQuestion,
  resultSplit,
  roomFor,
  stateOfProposal,
  stateOfSurvey,
  stepDone,
  surveyInputOf,
  themeCount,
  topicOfRequest,
  type WizardProblem,
  type WizardState,
  type WizardStep,
  wizardProblem,
  wizardSteps,
} from './climate-wizard.js'
import './climate-wizard.css'

const text = climateMessages.wizard
const MIN_GROUP = 5

type Work =
  | { kind: 'idle' }
  | { kind: 'working'; since: number }
  | { kind: 'done'; seconds: number; model: boolean; count: number }
type Save = 'idle' | 'saving' | 'saved' | 'failed'
type Toast = { id: number; text: string; undo?: () => void }

export type WizardInit = {
  step: WizardStep
  state: WizardState | null
  surveyId: string | null
  objective: string
  work: Work
}

export type Suggestion = { label: string; why: string | null; objective: string }

const monthName = (date: string) =>
  new Intl.DateTimeFormat('pt-BR', { month: 'long', timeZone: 'UTC' }).format(new Date(`${date}T12:00:00Z`))

export function suggestionsFor(surveys: readonly SurveySummary[], today: string): Suggestion[] {
  const semester = Number(today.slice(5, 7)) <= 6 ? 1 : 2
  const last = surveys
    .filter((survey) => survey.kind === 'survey' && survey.status !== 'draft')
    .sort((a, b) => b.opensOn.localeCompare(a.opensOn))[0]
  const semesterLabel = interpolate(text.goal.suggestionSemester, { semester })
  return [
    {
      label: semesterLabel,
      why: last ? interpolate(text.goal.suggestionLast, { month: monthName(last.opensOn) }) : null,
      objective: semesterLabel,
    },
    { label: text.goal.suggestionWorkload, why: null, objective: text.goal.suggestionWorkload },
    {
      label: interpolate(text.goal.suggestionArrivals, { year: today.slice(0, 4) }),
      why: null,
      objective: interpolate(text.goal.suggestionArrivals, { year: today.slice(0, 4) }),
    },
  ]
}

function rich(
  template: string,
  values: Record<string, string | number>,
  bold: readonly string[],
): ReactNode[] {
  return template.split(/(\{\w+\})/).map((part) => {
    const key = part.startsWith('{') ? part.slice(1, -1) : null
    if (key === null || values[key] === undefined) return part
    const value = String(values[key])
    return bold.includes(key) ? <b key={key}>{value}</b> : value
  })
}

const listNames = (names: readonly string[]) =>
  new Intl.ListFormat('pt-BR', { style: 'long', type: 'conjunction' }).format(names)

function countLine(groups: readonly QuestionGroup[]) {
  const count = questionsOf(groups).length
  const themes = themeCount(groups)
  const minutes = minutesToAnswer(count)
  return interpolate(text.questions.count, {
    count,
    questions: plural(count, text.questions.questionWord),
    themes,
    themesWord: plural(themes, text.questions.themeWord),
    minutes,
    minutesWord: plural(minutes, text.questions.minuteWord),
  })
}

function peopleLabel(count: number) {
  return interpolate(plural(count, text.audience.people), { count })
}

function Elapsed({ since }: { since: number }) {
  const [now, setNow] = useState(since)
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 250)
    return () => window.clearInterval(id)
  }, [])
  return <span className="cw-elapsed">{Math.max(1, Math.round((now - since) / 1000))} s</span>
}

function AiSays({ working, children }: { working?: boolean; children: ReactNode }) {
  return (
    <p className="cw-ai-says" role="status">
      <AiMark working={working} />
      <span className={working ? 'cw-shimmer' : undefined}>{children}</span>
    </p>
  )
}

function Reason({ children }: { children: ReactNode }) {
  return (
    <p className="cw-reason">
      <AiMark />
      <span>{children}</span>
    </p>
  )
}

function StepRail({
  current,
  state,
  onGo,
  people,
}: {
  current: WizardStep
  state: WizardState | null
  onGo: (step: WizardStep) => void
  people: number
}) {
  const summary: Record<WizardStep, string> = {
    goal: state ? state.objective || state.name : '',
    questions: state ? (countLine(state.groups).split(',')[0] ?? '') : '',
    audience: state ? `${peopleLabel(people)}, de ${dateSpan(state.opensOn, state.closesOn)}` : '',
    review: '',
  }
  return (
    <nav className="cw-rail" aria-label={text.steps.label}>
      <ol>
        {wizardSteps.map((step, index) => {
          const done = stepDone(step, current)
          const reachable = state !== null || step === 'goal'
          return (
            <li key={step}>
              <button
                type="button"
                className={['cw-step', step === current ? 'is-current' : '', done ? 'is-done' : ''].join(' ')}
                aria-current={step === current ? 'step' : undefined}
                disabled={!reachable}
                onClick={() => onGo(step)}
              >
                <span className="cw-step-n" aria-hidden="true">
                  {done ? <Check weight="bold" /> : index + 1}
                </span>
                <span className="cw-step-t">{text.steps[step]}</span>
                {done && summary[step] ? <span className="cw-step-sum">{summary[step]}</span> : null}
              </button>
            </li>
          )
        })}
      </ol>
    </nav>
  )
}

function GoalStep({
  objective,
  onObjective,
  onSubmit,
  suggestions,
  work,
  state,
  kindPicked,
  onKind,
  problem,
}: {
  objective: string
  onObjective: (value: string) => void
  onSubmit: () => void
  suggestions: readonly Suggestion[]
  work: Work
  state: WizardState | null
  kindPicked: SurveyKind | null
  onKind: (kind: SurveyKind) => void
  problem: string | null
}) {
  const id = useId()
  const area = useAutoGrow(objective)
  const onKey = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault()
      onSubmit()
    }
  }
  const kind = kindPicked ?? state?.kind ?? null
  return (
    <div className="cw-view">
      <div>
        <h2 className="cw-h1">{text.goal.title}</h2>
        <p className="cw-sub" id={`${id}-lead`}>
          {text.goal.lead}
        </p>
      </div>
      <div className="cw-composer">
        <label className="e-visually-hidden" htmlFor={id}>
          {text.goal.label}
        </label>
        <textarea
          ref={area}
          id={id}
          className="cw-composer-text"
          rows={2}
          maxLength={500}
          value={objective}
          placeholder={text.goal.placeholder}
          aria-describedby={`${id}-lead`}
          onChange={(event) => onObjective(event.target.value)}
          onKeyDown={onKey}
        />
      </div>
      {work.kind === 'working' ? (
        <AiSays working>
          {text.goal.working} <Elapsed since={work.since} />
        </AiSays>
      ) : null}
      {!state && work.kind !== 'working' ? (
        <fieldset className="cw-choices">
          <legend className="e-visually-hidden">{text.goal.suggestions}</legend>
          {suggestions.map((suggestion) => (
            <button
              key={suggestion.label}
              type="button"
              className="cw-choice"
              onClick={() => onObjective(suggestion.objective)}
            >
              {suggestion.label}
              {suggestion.why ? <span className="cw-why">{suggestion.why}</span> : null}
            </button>
          ))}
        </fieldset>
      ) : null}
      {problem ? (
        <p className="cw-problem" role="alert">
          {problem}
        </p>
      ) : null}
      {state && kind ? (
        <div className="cw-kinds-wrap">
          <div className="cw-kinds" role="radiogroup" aria-label={text.goal.kindLabel}>
            {(['pulse', 'survey'] as const).map((option) => (
              // biome-ignore lint/a11y/useSemanticElements: the card holds a title and a line of help, so it is a button with the radio role like the shared RadioGroup
              <button
                key={option}
                type="button"
                role="radio"
                aria-checked={kind === option}
                className={kind === option ? 'cw-kind is-on' : 'cw-kind'}
                onClick={() => onKind(option)}
              >
                <span className="cw-kind-title">
                  {text.goal.kinds[option].title}
                  {state.kindReason && state.kind === option ? (
                    <span className="cw-kind-badge">{text.goal.suggested}</span>
                  ) : null}
                </span>
                <span className="cw-kind-text">{text.goal.kinds[option].text}</span>
              </button>
            ))}
          </div>
          {state.kindReason ? <Reason>{state.kindReason}</Reason> : null}
        </div>
      ) : null}
    </div>
  )
}

function QuestionRow({
  question,
  number,
  busy,
  onChange,
  onSwap,
  onRemove,
}: {
  question: Question
  number: number
  busy: boolean
  onChange: (value: string) => void
  onSwap: () => void
  onRemove: () => void
}) {
  const [editing, setEditing] = useState<string | null>(null)
  const id = useId()
  const save = (event: FormEvent) => {
    event.preventDefault()
    const value = editing?.trim() ?? ''
    if (value.length >= 3) onChange(value)
    setEditing(null)
  }
  return (
    <li className={busy ? 'cw-q is-busy' : 'cw-q'} style={{ '--n': number } as CSSProperties}>
      <span className="cw-q-n">{number}</span>
      {editing !== null ? (
        <form className="cw-q-edit" onSubmit={save}>
          <label className="e-visually-hidden" htmlFor={id}>
            {interpolate(text.questions.editLabel, { number })}
          </label>
          <input
            id={id}
            className="cw-input"
            value={editing}
            maxLength={300}
            // biome-ignore lint/a11y/noAutofocus: the person asked to change this question, so the field takes the focus in place
            autoFocus
            onChange={(event) => setEditing(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') setEditing(null)
            }}
          />
          <Button size="sm" variant="primary" type="submit">
            {text.questions.done}
          </Button>
          <Button size="sm" variant="quiet" onClick={() => setEditing(null)}>
            {text.questions.cancel}
          </Button>
        </form>
      ) : (
        <span className="cw-q-text">
          {busy ? <span className="cw-shimmer">{text.questions.swapping}</span> : question.text}
        </span>
      )}
      {editing === null ? (
        <span className="cw-q-side">
          <span className="cw-tag">{climateMessages.questionKind[question.kind]}</span>
          <span className="cw-q-acts">
            <Button
              size="sm"
              variant="quiet"
              aria-label={interpolate(text.questions.changeLabel, { number })}
              disabled={busy}
              onClick={() => setEditing(question.text)}
            >
              <PencilSimple aria-hidden="true" />
              {text.questions.change}
            </Button>
            <Button
              size="sm"
              variant="quiet"
              aria-label={interpolate(text.questions.swapLabel, { number })}
              disabled={busy}
              onClick={onSwap}
            >
              <ArrowsClockwise aria-hidden="true" />
              {text.questions.swap}
            </Button>
            <Button
              size="sm"
              variant="quiet"
              aria-label={interpolate(text.questions.removeLabel, { number })}
              disabled={busy}
              onClick={onRemove}
            >
              <X aria-hidden="true" />
            </Button>
          </span>
        </span>
      ) : null}
    </li>
  )
}

function QuestionsStep({
  state,
  work,
  busyKey,
  asking,
  askError,
  onChange,
  onSwap,
  onRemove,
  onAsk,
}: {
  state: WizardState | null
  work: Work
  busyKey: string | null
  asking: boolean
  askError: string | null
  onChange: (key: string, value: string) => void
  onSwap: (question: Question, topic: string | null) => void
  onRemove: (key: string) => void
  onAsk: (request: string) => void
}) {
  const [request, setRequest] = useState('')
  const id = useId()
  const room = state ? roomFor(state) : 0
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!request.trim() || room <= 0) return
    onAsk(request)
    setRequest('')
  }
  let number = 0
  return (
    <div className="cw-view">
      <div>
        <h2 className="cw-h1">{text.questions.title}</h2>
        {state ? <p className="cw-sub">{countLine(state.groups)}</p> : null}
      </div>
      {work.kind === 'working' ? (
        <AiSays working>
          {text.questions.working} <Elapsed since={work.since} />
        </AiSays>
      ) : work.kind === 'done' && state ? (
        work.model ? (
          <p className="cw-note">{text.questions.fromModel}</p>
        ) : (
          <AiSays>
            {interpolate(text.questions.chose, {
              count: work.count,
              questions: plural(work.count, text.questions.questionWord),
              seconds: work.seconds,
            })}
          </AiSays>
        )
      ) : null}
      {work.kind === 'working' ? (
        <div className="cw-themes" aria-hidden="true">
          {[0, 1, 2].map((index) => (
            <div key={index} className="cw-theme cw-theme-bones">
              <div className="cw-theme-head">
                <span className="cw-bone" style={{ width: '22%' }} />
              </div>
              {[0, 1].map((row) => (
                <div key={row} className="cw-q">
                  <span className="cw-bone" style={{ width: '62%' }} />
                </div>
              ))}
            </div>
          ))}
        </div>
      ) : state ? (
        state.groups.length === 0 ? (
          <p className="cw-note">{text.questions.none}</p>
        ) : (
          <div className="cw-themes">
            {state.groups.map((group, index) => (
              <section
                key={group.topic ?? 'closing'}
                className="cw-theme"
                style={{ '--i': index } as CSSProperties}
                aria-label={group.topic ?? text.questions.closing}
              >
                <header className="cw-theme-head">
                  <h3 className="cw-h3">{group.topic ?? text.questions.closing}</h3>
                  {group.reason ? (
                    <span className="cw-theme-reason">
                      <AiMark />
                      {group.reason}
                    </span>
                  ) : null}
                </header>
                <ol className="cw-q-list">
                  {group.questions.map((question) => {
                    number += 1
                    return (
                      <QuestionRow
                        key={question.key}
                        question={question}
                        number={number}
                        busy={busyKey === question.key}
                        onChange={(value) => onChange(question.key, value)}
                        onSwap={() => onSwap(question, group.topic)}
                        onRemove={() => onRemove(question.key)}
                      />
                    )
                  })}
                </ol>
              </section>
            ))}
          </div>
        )
      ) : null}
      {state && work.kind !== 'working' ? (
        <form className="cw-ask" onSubmit={submit}>
          <AiMark working={asking} />
          <label className="e-visually-hidden" htmlFor={id}>
            {text.questions.askLabel}
          </label>
          <input
            id={id}
            className="cw-ask-input"
            value={request}
            maxLength={300}
            disabled={room <= 0 || asking}
            placeholder={asking ? text.questions.asking : text.questions.askPlaceholder}
            aria-describedby={room <= 0 || askError ? `${id}-note` : undefined}
            onChange={(event) => setRequest(event.target.value)}
          />
          <Button size="sm" type="submit" disabled={room <= 0 || asking || !request.trim()}>
            {text.questions.ask}
          </Button>
        </form>
      ) : null}
      {state && (room <= 0 || askError) ? (
        <p className="cw-problem" id={`${id}-note`} role={askError ? 'alert' : undefined}>
          {askError ?? text.questions.full}
        </p>
      ) : null}
    </div>
  )
}

function AudienceStep({
  state,
  org,
  onChange,
  onToggle,
}: {
  state: WizardState
  org: Organization
  onChange: (next: Partial<WizardState>) => void
  onToggle: (teamId: string, on: boolean) => void
}) {
  const people = audienceSize(state, org.teams, org.headcount)
  const split = resultSplit(state, org.teams, MIN_GROUP)
  const covered = useMemo(() => coveredTeams(org.teams, state.teamIds), [org.teams, state.teamIds])
  return (
    <div className="cw-view">
      <h2 className="cw-h1">{text.audience.title}</h2>
      <div className="cw-field">
        <span className="cw-label" aria-hidden="true">
          {text.audience.who}
        </span>
        <div className="cw-who">
          <ChoiceGroup
            label={text.audience.who}
            choices={[
              { id: 'everyone', label: text.audience.everyone },
              { id: 'some', label: text.audience.some },
            ]}
            value={state.everyone ? 'everyone' : 'some'}
            onChange={(choice) => onChange({ everyone: choice === 'everyone', audienceReason: null })}
          />
          <span className="cw-count">{peopleLabel(people)}</span>
        </div>
        {state.audienceReason ? (
          <Reason>
            {state.everyone
              ? interpolate(text.audience.suggestedEveryone, { reason: state.audienceReason })
              : interpolate(text.audience.suggestedSome, {
                  names: listNames(
                    org.teams.filter((team) => state.teamIds.includes(team.id)).map((team) => team.name),
                  ),
                  reason: state.audienceReason,
                })}
          </Reason>
        ) : null}
        {state.everyone ? null : (
          <fieldset className="cw-teams">
            <legend className="e-label">{text.audience.teams}</legend>
            <div className="cw-team-grid">
              {branchesOf(org.teams).map((branch) => (
                <div key={branch[0]?.id} className="cw-branch">
                  {branch.map((team) => (
                    <Checkbox
                      key={team.id}
                      className={`cw-team cw-depth-${Math.min(team.depth, 3)}`}
                      checked={state.teamIds.includes(team.id) || covered.has(team.id)}
                      disabled={covered.has(team.id)}
                      onChange={(on) => onToggle(team.id, on)}
                    >
                      {team.name}
                      <span className="cw-team-count">{team.headcount}</span>
                    </Checkbox>
                  ))}
                </div>
              ))}
            </div>
          </fieldset>
        )}
      </div>
      {split.length > 0 ? (
        <div className="cw-field">
          <h3 className="cw-label">{text.audience.split}</h3>
          <ul className="cw-split">
            {split.map((group) => (
              <li key={group.id} className={group.small ? 'is-small' : undefined}>
                <span>
                  {group.name}
                  {group.small ? ` · ${text.audience.onlyTotal}` : ''}
                </span>
                <span className="cw-num">{group.headcount}</span>
              </li>
            ))}
          </ul>
          <p className="cw-help">{interpolate(text.audience.splitHelp, { min: MIN_GROUP })}</p>
        </div>
      ) : null}
      <div className="cw-field">
        <h3 className="cw-label">{text.audience.when}</h3>
        <div className="cw-dates">
          <DatePicker
            display="long"
            label={text.audience.opensOn}
            value={state.opensOn}
            onChange={(value) => (value ? onChange({ opensOn: value }) : undefined)}
          />
          <DatePicker
            display="long"
            label={text.audience.closesOn}
            value={state.closesOn}
            min={state.opensOn}
            onChange={(value) => (value ? onChange({ closesOn: value }) : undefined)}
          />
        </div>
        <p className="cw-help">{text.audience.whenHelp}</p>
      </div>
    </div>
  )
}

function SlackPreview({ state }: { state: WizardState }) {
  const intro = pulseText.intro(text.review.previewName, state.kind, state.name || '…', state.closesOn)
  const batch = firstMessage(questionsOf(state.groups))
  const [before = '', bold = '', ...after] = intro.split('*')
  return (
    <figure className="cw-slack">
      <figcaption className="cw-slack-cap">
        <SlackLogo aria-hidden="true" />
        {text.review.preview}
      </figcaption>
      <div className="cw-slack-card">
        <p className="cw-slack-who">
          <span className="cw-slack-app" aria-hidden="true">
            <AiMark />
          </span>
          {text.review.previewApp}
        </p>
        <p>
          {before}
          <b>{bold}</b>
          {after.join('*')}
        </p>
        <ol className="cw-slack-qs">
          {batch.map((question) => (
            <li key={question.key}>
              <span className="cw-slack-q">{question.text}</span>
              <span className="cw-slack-hint">{scaleHint[question.kind]}</span>
            </li>
          ))}
        </ol>
        <p className="cw-slack-hint">{pulseText.answerHint}</p>
      </div>
    </figure>
  )
}

function ReviewStep({
  state,
  org,
  problem,
  onGo,
  onName,
}: {
  state: WizardState
  org: Organization
  problem: string | null
  onGo: (step: WizardStep) => void
  onName: (name: string) => void
}) {
  const id = useId()
  const [naming, setNaming] = useState(state.name.trim().length < 3)
  const questions = questionsOf(state.groups)
  const people = audienceSize(state, org.teams, org.headcount)
  const small = resultSplit(state, org.teams, MIN_GROUP).filter((group) => group.small)
  const themes = themeCount(state.groups)
  const messages = messageCount(questions)
  const minutes = minutesToAnswer(questions.length)
  const change = (step: WizardStep, part: keyof typeof text.review.parts) => (
    <button
      type="button"
      className="cw-link"
      aria-label={interpolate(text.review.changeLabel, { part: text.review.parts[part] })}
      onClick={() => onGo(step)}
    >
      {text.review.change}
    </button>
  )
  return (
    <div className="cw-view cw-view-wide">
      <div>
        <h2 className="cw-h1">{text.review.title}</h2>
        {naming ? (
          <form
            className="cw-name"
            onSubmit={(event) => {
              event.preventDefault()
              setNaming(false)
            }}
          >
            <label className="cw-label" htmlFor={id}>
              {text.review.name}
            </label>
            <span className="cw-name-row">
              <input
                id={id}
                className="cw-input"
                value={state.name}
                maxLength={120}
                // biome-ignore lint/a11y/noAutofocus: the person asked to change the name, so the field takes the focus in place
                autoFocus
                onChange={(event) => onName(event.target.value)}
              />
              <Button size="sm" variant="primary" type="submit">
                {text.questions.done}
              </Button>
            </span>
          </form>
        ) : (
          <p className="cw-sub">
            {state.name}{' '}
            <button
              type="button"
              className="cw-link"
              aria-label={text.review.nameChange}
              onClick={() => setNaming(true)}
            >
              {text.review.change}
            </button>
          </p>
        )}
      </div>
      <div className="cw-review">
        <ul className="cw-facts">
          <li>
            <UsersThree aria-hidden="true" />
            <span>
              {rich(
                text.review.who,
                { people: peopleLabel(people), span: dateSpan(state.opensOn, state.closesOn) },
                ['people', 'span'],
              )}
            </span>
            {change('audience', 'audience')}
          </li>
          <li>
            <ListChecks aria-hidden="true" />
            <span>
              {rich(
                text.review.questions,
                {
                  count: `${questions.length} ${plural(questions.length, text.questions.questionWord)}`,
                  themes,
                  themesWord: plural(themes, text.questions.themeWord),
                  messages,
                  messagesWord: plural(messages, text.review.messageWord),
                  minutes,
                  minutesWord: plural(minutes, text.questions.minuteWord),
                },
                ['count'],
              )}
            </span>
            {change('questions', 'questions')}
          </li>
          <li>
            <Eye aria-hidden="true" />
            <span>
              {interpolate(text.review.groups, { min: MIN_GROUP })}
              {small.length > 0
                ? ` ${interpolate(text.review.smallGroups, {
                    names: small.map((group) => group.name).join(', '),
                    verb: plural(small.length, text.review.smallVerb),
                  })}`
                : ''}
            </span>
            {change('audience', 'groups')}
          </li>
          <li>
            <EnvelopeSimple aria-hidden="true" />
            <span>{interpolate(text.review.report, { date: dayMonth(state.closesOn) })}</span>
          </li>
        </ul>
        <SlackPreview state={state} />
      </div>
      {problem ? (
        <p className="cw-problem" role="alert">
          {problem}
        </p>
      ) : null}
    </div>
  )
}

export function branchesOf(teams: readonly TeamOption[]): TeamOption[][] {
  const branches: TeamOption[][] = []
  for (const team of teams) {
    const last = branches.at(-1)
    if (team.depth === 0 || !last) branches.push([team])
    else last.push(team)
  }
  return branches
}

const problemText = (problem: WizardProblem | null) =>
  problem ? interpolate(text.problems[problem], { min: MIN_GROUP }) : null

export function ClimateWizard({
  init,
  org,
  today,
  suggestions,
}: {
  init: WizardInit
  org: Organization
  today: string
  suggestions: readonly Suggestion[]
}) {
  const navigate = useNavigate()
  const [step, setStep] = useState<WizardStep>(init.step)
  const [state, setState] = useState<WizardState | null>(init.state)
  const [objective, setObjective] = useState(init.objective)
  const [proposedFor, setProposedFor] = useState<string | null>(init.state ? init.objective : null)
  const [kindPicked, setKindPicked] = useState<SurveyKind | null>(null)
  const [work, setWork] = useState<Work>(init.work)
  const [goalProblem, setGoalProblem] = useState<string | null>(null)
  const [busyKey, setBusyKey] = useState<string | null>(null)
  const [asking, setAsking] = useState(false)
  const [askError, setAskError] = useState<string | null>(null)
  const [save, setSave] = useState<Save>(init.surveyId ? 'saved' : 'idle')
  const [finishing, setFinishing] = useState(false)
  const [finishError, setFinishError] = useState<string | null>(null)
  const [toast, setToast] = useState<Toast | null>(null)
  const surveyId = useRef<string | null>(init.surveyId)
  const pending = useRef<Promise<string | null> | null>(null)
  const dirty = useRef(false)

  const people = state ? audienceSize(state, org.teams, org.headcount) : 0
  const problem = state ? wizardProblem(state, people, MIN_GROUP) : 'questions'

  useEffect(() => {
    document.title = pageTitle(state?.name || text.crumbNew)
  }, [state?.name])

  const show = useCallback((message: string, undo?: () => void) => {
    setToast({ id: Date.now(), text: message, undo })
  }, [])

  useEffect(() => {
    if (!toast) return
    const id = window.setTimeout(() => setToast(null), 5000)
    return () => window.clearTimeout(id)
  }, [toast])

  const persist = useCallback(
    async (current: WizardState): Promise<string | null> => {
      if (wizardProblem(current, audienceSize(current, org.teams, org.headcount), MIN_GROUP))
        return surveyId.current
      setSave('saving')
      const input = surveyInputOf(current)
      try {
        const saved = surveyId.current
          ? await updateSurvey(surveyId.current, input)
          : await createSurvey(input)
        surveyId.current = saved.id
        setSave('saved')
        return saved.id
      } catch {
        setSave('failed')
        return surveyId.current
      }
    },
    [org],
  )

  useEffect(() => {
    if (!state || !dirty.current) return
    const id = window.setTimeout(() => {
      dirty.current = false
      pending.current = (pending.current ?? Promise.resolve(null)).then(() => persist(state))
    }, 700)
    return () => window.clearTimeout(id)
  }, [state, persist])

  const change = (next: (current: WizardState) => WizardState) => {
    setState((current) => {
      if (!current) return current
      dirty.current = true
      return next(current)
    })
  }

  const propose = async (kind: SurveyKind | null) => {
    const goal = objective.trim()
    const since = Date.now()
    setWork({ kind: 'working', since })
    setGoalProblem(null)
    setStep('questions')
    try {
      const proposal = await proposeSurvey({ kind, objective: goal || null })
      dirty.current = true
      setState(stateOfProposal(goal, proposal))
      setProposedFor(goal)
      setKindPicked(null)
      setWork({
        kind: 'done',
        seconds: Math.max(1, Math.round((Date.now() - since) / 1000)),
        model: proposal.source === 'model',
        count: proposal.themes.reduce((sum, theme) => sum + theme.questions.length, proposal.closing.length),
      })
    } catch {
      setWork({ kind: 'idle' })
      setStep('goal')
      setGoalProblem(text.goal.failed)
    }
  }

  const fromGoal = () => {
    const goal = objective.trim()
    if (!goal && !state) {
      setGoalProblem(text.goal.empty)
      return
    }
    const kindChanged = kindPicked !== null && kindPicked !== state?.kind
    if (state && (goal === proposedFor || !goal) && !kindChanged) {
      setStep('questions')
      return
    }
    void propose(kindPicked)
  }

  const finish = async (open: boolean) => {
    if (!state || finishing) return
    setFinishing(true)
    setFinishError(null)
    await pending.current
    const id = await persist(state)
    if (!id) {
      setFinishing(false)
      setFinishError(problemText(problem) ?? text.failed)
      return
    }
    try {
      if (open) await openSurvey(id)
      navigate(open ? `/climate/surveys/${id}` : '/climate')
    } catch (error) {
      setFinishing(false)
      setFinishError(
        error instanceof ClimateRequestError && error.code === 'audience_too_small'
          ? problemText('audience')
          : error instanceof ClimateRequestError && error.code === 'invalid_state'
            ? text.notDraft
            : text.failed,
      )
    }
  }

  const next = () => {
    if (step === 'goal') fromGoal()
    else if (step === 'questions' && state && work.kind !== 'working') setStep('audience')
    else if (step === 'audience') setStep('review')
    else if (step === 'review') void finish(true)
  }

  const removeOne = (key: string) => {
    if (!state) return
    const before = state.groups
    change((current) => ({ ...current, groups: removeQuestion(current.groups, key) }))
    show(text.questions.removed, () => change((current) => ({ ...current, groups: before })))
  }

  const swap = async (question: Question, topic: string | null) => {
    if (!state) return
    setBusyKey(question.key)
    setAskError(null)
    try {
      const written = await proposeQuestion({
        kind: state.kind,
        objective: state.objective || null,
        topic,
        current: question.text,
        instruction: null,
        existing: questionsOf(state.groups),
      })
      const before = state.groups
      change((current) => ({ ...current, groups: replaceQuestion(current.groups, question.key, written) }))
      show(text.questions.swapped, () => change((current) => ({ ...current, groups: before })))
    } catch {
      setAskError(text.questions.agentFailed)
    } finally {
      setBusyKey(null)
    }
  }

  const ask = async (request: string) => {
    if (!state) return
    setAsking(true)
    setAskError(null)
    try {
      const written = await proposeQuestion({
        kind: state.kind,
        objective: state.objective || null,
        topic: topicOfRequest(request),
        current: null,
        instruction: request.trim(),
        existing: questionsOf(state.groups),
      })
      change((current) => ({ ...current, groups: addQuestion(current.groups, written) }))
      show(text.questions.added, () =>
        change((current) => ({ ...current, groups: removeQuestion(current.groups, written.key) })),
      )
    } catch {
      setAskError(text.questions.agentFailed)
    } finally {
      setAsking(false)
    }
  }

  const go = (target: WizardStep) => {
    if (target === 'goal' || state) setStep(target)
  }

  const onKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey) && step !== 'goal') {
      event.preventDefault()
      next()
    }
  }

  const index = wizardSteps.indexOf(step)
  const opensToday = state ? state.opensOn <= today : false
  const primary =
    step === 'review'
      ? opensToday
        ? text.openNow
        : interpolate(text.schedule, { date: dayMonth(state?.opensOn ?? today) })
      : text.next[step]
  const blocked =
    (step === 'questions' && (work.kind === 'working' || !state || questionsOf(state.groups).length === 0)) ||
    (step === 'review' && (problem !== null || finishing)) ||
    (step === 'goal' && work.kind === 'working')

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the wrapper only listens for the Command and Enter shortcut that the main button already offers
    <div className="cw" onKeyDown={onKey}>
      <header className="e-top cw-top">
        <nav aria-label={climateMessages.crumb} className="pp-crumb">
          <Link className="pp-crumb-link" to="/climate">
            {climateMessages.crumb}
          </Link>
          <CaretRight aria-hidden="true" />
          <h1 aria-current="page">{init.surveyId ? text.crumbEdit : text.crumbNew}</h1>
        </nav>
        <span className={`cw-saved is-${save}`} role="status">
          {save === 'saved' ? <Check aria-hidden="true" /> : null}
          {text.save[save]}
        </span>
      </header>
      <div className="cw-body">
        <StepRail current={step} state={state} onGo={go} people={people} />
        <section className="cw-pane">
          <div className="cw-pane-body" key={step}>
            {step === 'goal' ? (
              <GoalStep
                objective={objective}
                onObjective={setObjective}
                onSubmit={fromGoal}
                suggestions={suggestions}
                work={work}
                state={state}
                kindPicked={kindPicked}
                onKind={setKindPicked}
                problem={goalProblem}
              />
            ) : null}
            {step === 'questions' ? (
              <QuestionsStep
                state={state}
                work={work}
                busyKey={busyKey}
                asking={asking}
                askError={askError}
                onChange={(key, value) =>
                  change((current) => ({
                    ...current,
                    groups: current.groups.map((group) => ({
                      ...group,
                      questions: group.questions.map((question) =>
                        question.key === key ? { ...question, text: value } : question,
                      ),
                    })),
                  }))
                }
                onSwap={(question, topic) => void swap(question, topic)}
                onRemove={removeOne}
                onAsk={(request) => void ask(request)}
              />
            ) : null}
            {step === 'audience' && state ? (
              <AudienceStep
                state={state}
                org={org}
                onChange={(patch) => change((current) => ({ ...current, ...patch }))}
                onToggle={(teamId, on) =>
                  change((current) => ({
                    ...current,
                    teamIds: toggleTeam(org.teams, current.teamIds, teamId, on),
                  }))
                }
              />
            ) : null}
            {step === 'review' && state ? (
              <ReviewStep
                state={state}
                org={org}
                problem={finishError ?? problemText(problem)}
                onGo={go}
                onName={(name) => change((current) => ({ ...current, name }))}
              />
            ) : null}
          </div>
          <footer className="cw-foot">
            {index > 0 ? (
              <Button variant="quiet" onClick={() => setStep(wizardSteps[index - 1] ?? 'goal')}>
                <ArrowLeft aria-hidden="true" />
                {text.back}
              </Button>
            ) : null}
            <span className="cw-grow" />
            {step === 'review' ? (
              <Button
                variant="quiet"
                disabled={finishing || problem !== null}
                onClick={() => void finish(false)}
              >
                {text.keepDraft}
              </Button>
            ) : null}
            <Button
              variant="primary"
              disabled={blocked}
              onClick={next}
              aria-keyshortcuts="Meta+Enter Control+Enter"
            >
              {primary}
              <span className="cw-kbd" aria-hidden="true">
                <Command />
                <KeyReturn />
              </span>
            </Button>
          </footer>
        </section>
      </div>
      {toast ? (
        <div className="cw-toast" role="status" key={toast.id}>
          {toast.text}
          {toast.undo ? (
            <Button
              size="sm"
              onClick={() => {
                toast.undo?.()
                setToast(null)
              }}
            >
              {text.questions.undo}
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

const localToday = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date())

export function ClimateWizardPage() {
  const session = useSession()
  const { surveyId } = useParams()
  const load = useCallback(
    async (signal: AbortSignal) => {
      const [org, surveys, survey] = await Promise.all([
        loadOrganization(signal),
        surveyId ? Promise.resolve([]) : loadSurveys(session)(signal),
        surveyId ? loadSurvey(surveyId, session)(signal) : Promise.resolve(null),
      ])
      return { org, surveys, survey }
    },
    [session, surveyId],
  )
  const resource = useResource(load)
  const today = localToday()
  if (resource.status === 'error' && isForbidden(resource.error))
    return (
      <div className="e-body">
        <EmptyState icon={LockSimple} title={text.forbidden.title} text={text.forbidden.text} />
      </div>
    )
  return (
    <ResourceView resource={resource} loading={text.loading} shape="detail" error={climateMessages.failure}>
      {({ org, surveys, survey }) =>
        survey && survey.status !== 'draft' ? (
          <div className="e-body">
            <EmptyState icon={LockSimple} title={text.notDraft} text={survey.name} />
          </div>
        ) : (
          <ClimateWizard
            key={survey?.id ?? 'new'}
            org={org}
            today={today}
            suggestions={suggestionsFor(surveys, today)}
            init={{
              step: survey ? 'review' : 'goal',
              state: survey ? stateOfSurvey(survey) : null,
              surveyId: survey?.id ?? null,
              objective: '',
              work: { kind: 'idle' },
            }}
          />
        )
      }
    </ResourceView>
  )
}
