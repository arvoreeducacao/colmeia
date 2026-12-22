import { CheckCircle, ClipboardText, X } from '@phosphor-icons/react'
import { type FormEvent, useState } from 'react'
import { Link } from 'react-router'
import { Button, ButtonLink } from '../../ui/button.js'
import { FieldLabel, useFieldIds } from '../../ui/field.js'
import { Textarea } from '../../ui/input.js'
import { RadioGroup } from '../../ui/radio-group.js'
import type { LessonView, SurveyQuestion, SurveyValues } from './api.js'
import { messages } from './messages.js'
import { surveyMessages } from './survey-messages.js'
import './survey.css'

const t = surveyMessages.lesson
const scale = ['1', '2', '3', '4', '5'] as const

export const missingScores = (questions: readonly SurveyQuestion[], values: SurveyValues) =>
  questions.filter((question) => question.kind === 'score' && typeof values[question.id] !== 'number').length

function OpenQuestion({
  question,
  value,
  onChange,
}: {
  question: SurveyQuestion
  value: string
  onChange: (value: string) => void
}) {
  const label = `${question.text} ${t.optional}`
  const ids = useFieldIds({ label })
  return (
    <div className="sv-open">
      <FieldLabel ids={ids} label={label} />
      <Textarea
        id={ids.controlId}
        rows={4}
        maxLength={2000}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  )
}

export function SurveyLesson({
  view,
  questions,
  backTo,
  initial = {},
  onFinish,
}: {
  view: LessonView
  questions: readonly SurveyQuestion[]
  backTo: string
  initial?: SurveyValues
  onFinish?: (values: SurveyValues) => void
}) {
  const [values, setValues] = useState<SurveyValues>(initial)
  const set = (id: string, value: number | string) => setValues((current) => ({ ...current, [id]: value }))
  const ready = missingScores(questions, values) === 0
  const scored = questions.some((question) => question.kind === 'score')
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (ready) onFinish?.(values)
  }
  return (
    <form className="lr-run" onSubmit={submit}>
      <div className="lr-top">
        <Link to={backTo} className="lr-close" aria-label={messages.lesson.close}>
          <X aria-hidden="true" />
        </Link>
      </div>
      <div className="lr-stage">
        <p className="lr-eyebrow">
          <ClipboardText aria-hidden="true" />
          {surveyMessages.kind}
        </p>
        <h1 className="lr-prompt">{view.lesson.title}</h1>
        {view.lesson.tip ? <p className="lr-video-tip">{view.lesson.tip}</p> : null}
        <p className="sv-warning" role="note">
          {t.warning} {t.once}
        </p>
        {scored ? <p className="sv-scale">{t.scale}</p> : null}
        <div className="sv-questions">
          {questions.map((question) => {
            const value = values[question.id]
            return question.kind === 'score' ? (
              <RadioGroup
                key={question.id}
                className="sv-score"
                label={question.text}
                look="plain"
                required
                options={scale.map((score) => ({
                  value: score,
                  label: score,
                  className: 'sv-score-option',
                }))}
                value={typeof value === 'number' ? (String(value) as (typeof scale)[number]) : null}
                onChange={(score) => set(question.id, Number(score))}
              />
            ) : (
              <OpenQuestion
                key={question.id}
                question={question}
                value={typeof value === 'string' ? value : ''}
                onChange={(text) => set(question.id, text)}
              />
            )
          })}
        </div>
      </div>
      {onFinish ? (
        <div className="lr-foot">
          <div className="lr-foot-inner">
            {ready ? null : (
              <p id="sv-pending" className="lr-instruction">
                {t.pending}
              </p>
            )}
          </div>
          <Button
            type="submit"
            variant="primary"
            size="lg"
            className="lr-foot-button"
            disabled={!ready}
            aria-describedby={ready ? undefined : 'sv-pending'}
          >
            {t.send}
          </Button>
        </div>
      ) : null}
    </form>
  )
}

export function SurveyAnswered({ backTo }: { backTo: string }) {
  return (
    <div className="lr-finished">
      <span className="lr-finished-mark">
        <CheckCircle weight="fill" aria-hidden="true" />
      </span>
      <h1 className="lr-finished-title">{t.answered.title}</h1>
      <p className="lr-finished-text">{t.answered.text}</p>
      <div className="lr-finished-actions">
        <ButtonLink size="lg" to={backTo}>
          {messages.lesson.done.back}
        </ButtonLink>
      </div>
    </div>
  )
}
