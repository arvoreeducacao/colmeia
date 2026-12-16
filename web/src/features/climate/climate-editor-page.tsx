import { Plus, X } from '@phosphor-icons/react'
import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import {
  MAX_PULSE_QUESTIONS,
  type Question,
  type QuestionKind,
  questionKinds,
  type SurveyInput,
  type SurveyKind,
  surveyKinds,
} from '../../../../src/pulse/model.js'
import { useResource } from '../../api/use-resource.js'
import { interpolate } from '../../i18n/format.js'
import { useSession } from '../../session/session-context.js'
import { PageHeader } from '../../shell/page-header.js'
import { Button, ButtonLink } from '../../ui/button.js'
import { Checkbox } from '../../ui/checkbox.js'
import { DatePicker } from '../../ui/date-picker.js'
import { HelpTip } from '../../ui/help-tip.js'
import { RadioGroup } from '../../ui/radio-group.js'
import { ResourceView } from '../../ui/resource-view.js'
import {
  ClimateRequestError,
  coveredTeams,
  createSurvey,
  loadModel,
  loadSurvey,
  loadTeams,
  type SurveyDetail,
  type TeamOption,
  toggleTeam,
  updateSurvey,
} from './climate-api.js'
import { climateMessages } from './climate-messages.js'

const text = climateMessages.editor

type QuestionDraft = { key: string; text: string; kind: QuestionKind; topic: string }

export type SurveyForm = {
  kind: SurveyKind
  name: string
  opensOn: string | null
  closesOn: string | null
  everyone: boolean
  teamIds: string[]
  questions: QuestionDraft[]
}

type Starters = Record<SurveyKind, Question[]>

const draftOf = (question: Question): QuestionDraft => ({
  key: question.key,
  text: question.text,
  kind: question.kind,
  topic: question.topic ?? '',
})

export function emptySurveyForm(starters: Starters): SurveyForm {
  return {
    kind: 'survey',
    name: '',
    opensOn: null,
    closesOn: null,
    everyone: true,
    teamIds: [],
    questions: starters.survey.map(draftOf),
  }
}

export function surveyFormOf(survey: SurveyDetail): SurveyForm {
  return {
    kind: survey.kind,
    name: survey.name,
    opensOn: survey.opensOn,
    closesOn: survey.closesOn,
    everyone: !survey.teamIds || survey.teamIds.length === 0,
    teamIds: survey.teamIds ?? [],
    questions: survey.questions.map(draftOf),
  }
}

const sameQuestions = (a: readonly QuestionDraft[], b: readonly QuestionDraft[]) =>
  JSON.stringify(a) === JSON.stringify(b)

export function switchKind(form: SurveyForm, kind: SurveyKind, starters: Starters): SurveyForm {
  if (kind === form.kind) return form
  const untouched = sameQuestions(form.questions, starters[form.kind].map(draftOf))
  return { ...form, kind, questions: untouched ? starters[kind].map(draftOf) : form.questions }
}

export function nextKey(questions: readonly QuestionDraft[]): string {
  const used = new Set(questions.map((question) => question.key))
  let number = questions.length + 1
  while (used.has(`question_${number}`)) number += 1
  return `question_${number}`
}

export function surveyProblem(form: SurveyForm): string | null {
  if (form.name.trim().length < 3) return text.problems.name
  if (!form.opensOn || !form.closesOn) return text.problems.dates
  if (form.closesOn < form.opensOn) return text.problems.order
  if (!form.everyone && form.teamIds.length === 0) return text.problems.teams
  if (form.questions.length === 0) return text.problems.questions
  if (form.questions.some((question) => question.text.trim().length < 3)) return text.problems.questionText
  if (form.kind === 'pulse' && form.questions.length > MAX_PULSE_QUESTIONS) return text.problems.pulse
  return null
}

export function surveyInputOf(form: SurveyForm): SurveyInput {
  return {
    kind: form.kind,
    name: form.name.trim(),
    opensOn: form.opensOn ?? '',
    closesOn: form.closesOn ?? '',
    teamIds: !form.everyone && form.teamIds.length > 0 ? form.teamIds : null,
    questions: form.questions.map((question) => ({
      key: question.key,
      text: question.text.trim(),
      kind: question.kind,
      topic: question.topic.trim() || null,
    })),
  }
}

function saveError(error: unknown): string {
  if (error instanceof ClimateRequestError && error.code && error.code in text.failure) {
    return text.failure[error.code as keyof typeof text.failure]
  }
  return text.failure.generic
}

const audienceOptions = [
  { value: 'everyone', label: text.audience.everyone },
  { value: 'some', label: text.audience.some },
] as const

const kindOptions = surveyKinds.map((kind) => ({ value: kind, label: climateMessages.kind[kind] }))
const answerOptions = questionKinds.map((kind) => ({
  value: kind,
  label: climateMessages.questionKind[kind],
}))

function QuestionEditor({
  question,
  number,
  onChange,
  onRemove,
}: {
  question: QuestionDraft
  number: number
  onChange: (question: QuestionDraft) => void
  onRemove: () => void
}) {
  const textId = useId()
  const topicId = useId()
  return (
    <li className="cl-question">
      <div className="cl-question-head">
        <b>{interpolate(text.question, { number })}</b>
        <Button
          variant="quiet"
          size="sm"
          aria-label={interpolate(text.remove, { number })}
          title={interpolate(text.remove, { number })}
          onClick={onRemove}
        >
          <X aria-hidden="true" />
        </Button>
      </div>
      <div className="e-field">
        <label className="e-label" htmlFor={textId}>
          {text.questionText}
        </label>
        <textarea
          id={textId}
          className="cl-textarea"
          rows={2}
          maxLength={300}
          value={question.text}
          onChange={(event) => onChange({ ...question, text: event.target.value })}
        />
      </div>
      <div className="cl-question-row">
        <RadioGroup
          label={text.answerKind}
          look="pill"
          options={answerOptions}
          value={question.kind}
          onChange={(kind) => onChange({ ...question, kind })}
        />
        <div className="e-field cl-topic">
          <label className="e-label" htmlFor={topicId}>
            {text.topic}
          </label>
          <input
            id={topicId}
            className="cl-input"
            type="text"
            maxLength={60}
            value={question.topic}
            placeholder={text.topicPlaceholder}
            onChange={(event) => onChange({ ...question, topic: event.target.value })}
          />
        </div>
      </div>
    </li>
  )
}

export function SurveyEditor({
  survey,
  starters,
  teams,
}: {
  survey: SurveyDetail | null
  starters: Starters
  teams: readonly TeamOption[]
}) {
  const navigate = useNavigate()
  const [form, setForm] = useState<SurveyForm>(() =>
    survey ? surveyFormOf(survey) : emptySurveyForm(starters),
  )
  const [tried, setTried] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const nameId = useId()
  const formRef = useRef<HTMLFormElement>(null)
  const [focusAt, setFocusAt] = useState<number | null>(null)
  useEffect(() => {
    if (focusAt === null) return
    const fields = formRef.current?.querySelectorAll<HTMLElement>('.cl-question textarea')
    const target = fields?.[focusAt] ?? formRef.current?.querySelector<HTMLElement>('[data-focus="add"]')
    target?.focus()
    setFocusAt(null)
  }, [focusAt])
  const problem = surveyProblem(form)
  const full = form.kind === 'pulse' && form.questions.length >= MAX_PULSE_QUESTIONS
  const set = <K extends keyof SurveyForm>(key: K, value: SurveyForm[K]) =>
    setForm((current) => ({ ...current, [key]: value }))
  const setQuestion = (index: number, question: QuestionDraft) =>
    setForm((current) => ({
      ...current,
      questions: current.questions.map((item, at) => (at === index ? question : item)),
    }))
  const covered = coveredTeams(teams, form.teamIds)
  const pickTeam = (id: string, on: boolean) =>
    setForm((current) => ({ ...current, teamIds: toggleTeam(teams, current.teamIds, id, on) }))
  const submit = async () => {
    setTried(true)
    if (problem) return
    setBusy(true)
    setError(null)
    try {
      const input = surveyInputOf(form)
      const saved = survey ? await updateSurvey(survey.id, input) : await createSurvey(input)
      navigate(`/climate/surveys/${saved.id}`)
    } catch (caught) {
      setError(saveError(caught))
    } finally {
      setBusy(false)
    }
  }
  return (
    <form
      ref={formRef}
      className="cl-form"
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        void submit()
      }}
    >
      <RadioGroup
        label={text.kind}
        look="pill"
        options={kindOptions}
        value={form.kind}
        onChange={(kind) => setForm((current) => switchKind(current, kind, starters))}
      />
      <div className="e-field">
        <label className="e-label" htmlFor={nameId}>
          {text.name.label}
        </label>
        <input
          id={nameId}
          className="cl-input"
          type="text"
          maxLength={120}
          value={form.name}
          placeholder={text.name.placeholder}
          aria-describedby={`${nameId}-hint`}
          onChange={(event) => set('name', event.target.value)}
        />
        <span className="e-field-hint" id={`${nameId}-hint`}>
          {text.name.hint}
        </span>
      </div>
      <div className="cl-form-row">
        <DatePicker label={text.opensOn} value={form.opensOn} onChange={(value) => set('opensOn', value)} />
        <DatePicker
          label={text.closesOn}
          value={form.closesOn}
          onChange={(value) => set('closesOn', value)}
        />
      </div>
      <p className="e-field-hint cl-period-hint">{text.periodHint}</p>
      <div className="cl-audience">
        <RadioGroup
          label={text.audience.label}
          look="pill"
          options={audienceOptions}
          value={form.everyone ? 'everyone' : 'some'}
          hint={text.audience.hint}
          onChange={(choice) => set('everyone', choice === 'everyone')}
        />
        {form.everyone ? null : (
          <fieldset className="cl-teams">
            <legend className="e-label">{text.audience.teams}</legend>
            <div className="cl-pills">
              {teams.map((team) => (
                <Checkbox
                  key={team.id}
                  look="pill"
                  checked={form.teamIds.includes(team.id) || covered.has(team.id)}
                  disabled={covered.has(team.id)}
                  onChange={(on) => pickTeam(team.id, on)}
                >
                  {team.name}
                </Checkbox>
              ))}
            </div>
          </fieldset>
        )}
      </div>
      <section className="cl-questions" aria-labelledby="cl-questions-title">
        <h2 className="cl-group-h" id="cl-questions-title">
          {text.questions}
          <HelpTip label={text.questions} text={text.questionsHelp} />
        </h2>
        <ol>
          {form.questions.map((question, index) => (
            <QuestionEditor
              key={question.key}
              question={question}
              number={index + 1}
              onChange={(next) => setQuestion(index, next)}
              onRemove={() => {
                set(
                  'questions',
                  form.questions.filter((_, at) => at !== index),
                )
                setFocusAt(index)
              }}
            />
          ))}
        </ol>
        <div className="cl-actions">
          <Button
            data-focus="add"
            disabled={full}
            onClick={() =>
              set('questions', [
                ...form.questions,
                { key: nextKey(form.questions), text: '', kind: 'scale', topic: '' },
              ])
            }
          >
            <Plus aria-hidden="true" />
            {text.add}
          </Button>
          {full ? <span className="e-field-hint">{text.pulseLimit}</span> : null}
        </div>
      </section>
      {(tried && problem) || error ? (
        <p className="e-field-error" role="alert">
          {error ?? problem}
        </p>
      ) : null}
      <div className="cl-actions">
        <Button type="submit" variant="primary" disabled={busy}>
          {busy ? text.saving : survey ? text.save : text.create}
        </Button>
        <ButtonLink to={survey ? `/climate/surveys/${survey.id}` : '/climate'}>{text.back}</ButtonLink>
      </div>
    </form>
  )
}

export function ClimateEditorPage() {
  const { surveyId } = useParams()
  const session = useSession()
  const load = useCallback(
    async (signal: AbortSignal) => {
      const [survey, pulse, full, teams] = await Promise.all([
        surveyId ? loadSurvey(surveyId, session)(signal) : Promise.resolve(null),
        loadModel('pulse')(signal),
        loadModel('survey')(signal),
        loadTeams(signal),
      ])
      return { survey, starters: { survey: full.questions, pulse: pulse.questions }, teams }
    },
    [surveyId, session],
  )
  const resource = useResource(load)
  return (
    <>
      <PageHeader title={surveyId ? text.editTitle : text.newTitle} />
      <div className="e-body">
        <ResourceView resource={resource} loading={text.loading} shape="form" error={climateMessages.failure}>
          {({ survey, starters, teams }) => (
            <SurveyEditor survey={survey} starters={starters} teams={teams} />
          )}
        </ResourceView>
      </div>
    </>
  )
}
