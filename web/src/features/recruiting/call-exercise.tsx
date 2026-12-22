import { interpolate } from '../../i18n/format.js'
import type { TrialExercise } from './api/schemas.js'
import { formatScore } from './format.js'
import { lineDiff } from './line-diff.js'
import { messages } from './messages.js'

const text = messages.salesCall.exercise
type Test = TrialExercise['tests'][number]

const testResult = (test: Test) =>
  test.status === 'failed'
    ? text.failed
    : test.status === 'done' && test.score !== null
      ? formatScore(test.score)
      : text.running

export const deliveredTest = (exercise: TrialExercise | null) =>
  exercise?.tests.find((test) => test.deliveredAt) ?? null

const outcomeText = (outcome: string) =>
  Object.hasOwn(text.outcomes, outcome) ? text.outcomes[outcome as keyof typeof text.outcomes] : outcome

export function CallExercise({ exercise }: { exercise: TrialExercise }) {
  const shown = deliveredTest(exercise) ?? exercise.tests.findLast((test) => test.status === 'done')
  const result = shown?.result
  return (
    <>
      <div className="rc-call-main">
        <h2 className="rc-call-title">{exercise.title}</h2>
        {deliveredTest(exercise) ? null : <p className="rc-call-status">{text.none}</p>}
        {shown?.content ? (
          <section className="rc-call-change">
            <h3 className="rc-brief-label">{text.change}</h3>
            <pre className="rc-diff-body">
              {lineDiff(exercise.base, shown.content).map((line) => (
                <span key={line.id} className={`rc-diff-line ${line.kind}`}>
                  <span className="rc-diff-mark" aria-hidden="true">
                    {line.kind === 'add' ? '+' : line.kind === 'del' ? '−' : ' '}
                  </span>
                  {line.text}
                </span>
              ))}
            </pre>
          </section>
        ) : null}
        {result?.cases.length ? (
          <section className="rc-call-replies">
            <h3 className="rc-brief-label">{text.cases}</h3>
            <ul>
              {result.cases.map((item) => (
                <li key={item.caseId}>
                  <p>
                    <b>{item.label}</b>
                    <span>{outcomeText(item.outcome)}</span>
                  </p>
                  {item.replies[0] ? <blockquote>{item.replies[0]}</blockquote> : null}
                  {item.reasons[0] ? <small>{item.reasons[0]}</small> : null}
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>
      <aside className="rc-call-side" aria-label={text.tests}>
        <p className="rc-call-score">
          {shown?.score == null ? (
            <span className="rc-call-noscore">{messages.salesCall.noScore}</span>
          ) : (
            <>
              <b className="e-num">{formatScore(shown.score)}</b> <span>{messages.salesCall.scoreOf}</span>
            </>
          )}
        </p>
        {result ? (
          <p className="rc-call-resolved">
            {interpolate(text.resolved, {
              done: result.targetsDone,
              targets: result.targets,
              kept: result.controlsKept,
              controls: result.controls,
            })}
          </p>
        ) : null}
        <section className="rc-call-objective">
          <h3 className="rc-brief-label">{text.objective}</h3>
          <p>{exercise.objective}</p>
        </section>
        {exercise.tests.length ? (
          <section className="rc-call-objective">
            <h3 className="rc-brief-label">{text.tests}</h3>
            <dl className="rc-call-tests">
              {exercise.tests.map((test) => (
                <div key={test.id}>
                  <dt>
                    {interpolate(test.deliveredAt ? text.delivered : text.test, { number: test.testNo })}
                    <small>
                      {interpolate(text.lines, { added: test.linesAdded, removed: test.linesRemoved })}
                    </small>
                  </dt>
                  <dd className="e-num">{testResult(test)}</dd>
                </div>
              ))}
            </dl>
          </section>
        ) : null}
      </aside>
    </>
  )
}
