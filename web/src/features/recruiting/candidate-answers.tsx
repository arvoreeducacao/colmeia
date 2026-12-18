import { type FormEvent, useCallback, useId, useState } from 'react'
import { useParams } from 'react-router'
import { interpolate } from '../../i18n/format.js'
import { Button } from '../../ui/button.js'
import { Textarea } from '../../ui/input.js'
import type { CandidateAnswers } from './api/schemas.js'
import { formatDay } from './format.js'
import { messages } from './messages.js'
import { useRecruiting } from './recruiting-context.js'
import { useLoader } from './use-loader.js'

const text = messages.candidateAnswers

type Answer = CandidateAnswers['answers'][number]
type Mode = 'reading' | 'editing' | 'confirming'

export function authorship(entry: Pick<Answer, 'at' | 'by' | 'edited'>): string {
  const date = formatDay(entry.at)
  if (!entry.by) return interpolate(text.saved, { date })
  return interpolate(entry.edited ? text.edited : text.answered, { name: entry.by, date })
}

function AnswerItem({
  entry,
  onChange,
  onRemove,
}: {
  entry: Answer
  onChange: (answer: string) => Promise<void>
  onRemove: () => Promise<void>
}) {
  const fieldId = useId()
  const problemId = useId()
  const [mode, setMode] = useState<Mode>('reading')
  const [value, setValue] = useState(entry.answer)
  const [state, setState] = useState<'idle' | 'short' | 'busy' | 'failed'>('idle')
  const run = (work: () => Promise<void>) => {
    setState('busy')
    work().then(
      () => {
        setState('idle')
        setMode('reading')
      },
      () => setState('failed'),
    )
  }
  const save = (event: FormEvent) => {
    event.preventDefault()
    if (state === 'busy') return
    if (value.trim().length < 2) {
      setState('short')
      return
    }
    run(() => onChange(value.trim()))
  }
  const problem = state === 'failed' ? messages.actionFailed : state === 'short' ? text.short : null
  return (
    <li className="rc-saved-answer">
      <p className="rc-saved-answer-question">{entry.question}</p>
      {mode === 'editing' ? (
        <form className="rc-saved-answer-form" onSubmit={save}>
          <label className="e-visually-hidden" htmlFor={fieldId}>
            {interpolate(text.label, { question: entry.question })}
          </label>
          <Textarea
            id={fieldId}
            rows={2}
            maxLength={1000}
            value={value}
            aria-invalid={state === 'short'}
            aria-describedby={problem ? problemId : undefined}
            onChange={(event) => {
              setValue(event.target.value)
              if (state === 'short') setState('idle')
            }}
          />
          {problem ? (
            <p id={problemId} className="rc-saved-answer-problem" role="alert">
              {problem}
            </p>
          ) : null}
          <div className="rc-saved-answer-actions">
            <Button type="submit" variant="primary" size="sm" disabled={state === 'busy'}>
              {text.save}
            </Button>
            <Button
              variant="quiet"
              size="sm"
              disabled={state === 'busy'}
              onClick={() => {
                setValue(entry.answer)
                setState('idle')
                setMode('reading')
              }}
            >
              {text.cancel}
            </Button>
          </div>
        </form>
      ) : (
        <>
          <p className="rc-saved-answer-text">{entry.answer}</p>
          <p className="rc-saved-answer-meta">{authorship(entry)}</p>
          {mode === 'confirming' ? (
            <div className="rc-saved-answer-actions">
              <span className="rc-saved-answer-confirm">{text.confirm}</span>
              <Button
                size="sm"
                className="is-danger"
                disabled={state === 'busy'}
                onClick={() => run(onRemove)}
              >
                {text.remove}
              </Button>
              <Button
                variant="quiet"
                size="sm"
                disabled={state === 'busy'}
                onClick={() => setMode('reading')}
              >
                {text.cancel}
              </Button>
            </div>
          ) : (
            <div className="rc-saved-answer-actions">
              <Button variant="quiet" size="sm" onClick={() => setMode('editing')}>
                {text.edit}
              </Button>
              <Button variant="quiet" size="sm" onClick={() => setMode('confirming')}>
                {text.remove}
              </Button>
            </div>
          )}
          {state === 'failed' ? (
            <p className="rc-saved-answer-problem" role="alert">
              {messages.actionFailed}
            </p>
          ) : null}
        </>
      )}
    </li>
  )
}

export function CandidateAnswersView({
  answers,
  onChange,
  onRemove,
}: {
  answers: readonly Answer[]
  onChange: (answerId: string, answer: string) => Promise<void>
  onRemove: (answerId: string) => Promise<void>
}) {
  const titleId = useId()
  return (
    <section className="rc-setup-section" aria-labelledby={titleId}>
      <header className="rc-setup-head">
        <h2 id={titleId}>{text.title}</h2>
        <p className="rc-setup-sub">{text.sub}</p>
      </header>
      {answers.length === 0 ? (
        <p className="rc-setup-sub">{text.empty}</p>
      ) : (
        <ul className="rc-saved-answers">
          {answers.map((entry) => (
            <AnswerItem
              key={`${entry.id}:${entry.answer}`}
              entry={entry}
              onChange={(answer) => onChange(entry.id, answer)}
              onRemove={() => onRemove(entry.id)}
            />
          ))}
        </ul>
      )}
    </section>
  )
}

export function CandidateAnswersSection() {
  const { openingId = '' } = useParams()
  const { client } = useRecruiting()
  const load = useCallback(() => client.getCandidateAnswers(openingId), [client, openingId])
  const { state, replace } = useLoader(load)
  if (state.status !== 'ready') return null
  return (
    <CandidateAnswersView
      answers={state.data.answers}
      onChange={async (answerId, answer) =>
        replace(await client.changeCandidateAnswer(openingId, answerId, answer))
      }
      onRemove={async (answerId) => replace(await client.removeCandidateAnswer(openingId, answerId))}
    />
  )
}
