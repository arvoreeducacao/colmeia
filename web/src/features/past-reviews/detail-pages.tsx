import { useMemo } from 'react'
import { useParams } from 'react-router'
import { MIN_GROUP_SIZE } from '../../../../src/core/groups.js'
import { useResource } from '../../api/use-resource.js'
import { formatCalendarDate, interpolate, plural } from '../../i18n/format.js'
import { ModelHead } from '../../ui/model-head.js'
import { withKeys } from '../hiring-history/format.js'
import {
  loadFeedback,
  loadReview,
  loadSurvey,
  type PastArea,
  type PastFeedbackDetail,
  type PastReviewDetail,
  type PastSurveyDetail,
} from './api.js'
import { messages } from './messages.js'
import { formatRange, oneDecimal, PastDetail } from './parts.js'

const r = messages.review

export function reviewSummary({ average, scaleMax, zone }: PastReviewDetail['result']): string {
  if (average === null) return r.noAverage
  const text = scaleMax
    ? interpolate(r.average, { average: oneDecimal(average), max: scaleMax })
    : interpolate(r.averageOnly, { average: oneDecimal(average) })
  return interpolate(zone ? r.withZone : r.withoutZone, { average: text, zone: zone ?? '' })
}

export function ReviewCriteria({ criteria }: { criteria: PastReviewDetail['result']['criteria'] }) {
  return (
    <ol className="pr-criteria">
      {withKeys(criteria, (criterion) => criterion.name).map(({ key: name, item: criterion }) => (
        <li key={name}>
          <div className="pr-criterion-head">
            <h3>{criterion.name}</h3>
            <p className="pr-scores">
              {(['self', 'leader', 'average'] as const).map((key) => {
                const value = criterion[key]
                return value === null ? null : (
                  <span key={key}>
                    {key === 'average' ? r.mean : r[key]} <b className="e-num">{oneDecimal(value)}</b>
                  </span>
                )
              })}
            </p>
          </div>
          <div className="pr-criterion-body">
            {criterion.detail ? <p className="e-muted">{criterion.detail}</p> : null}
            {withKeys(criterion.comments, (comment) => comment.text).map(({ key, item: comment }) => (
              <div key={key} className="pr-comment">
                <p>{comment.text}</p>
                {comment.author === undefined ? null : (
                  <span className="e-muted">{comment.author ?? r.noAuthor}</span>
                )}
              </div>
            ))}
          </div>
        </li>
      ))}
    </ol>
  )
}

export function PastReviewPage({ area }: { area: PastArea }) {
  const { id = '' } = useParams()
  const load = useMemo(() => loadReview(id, area), [id, area])
  return (
    <PastDetail area={area} resource={useResource(load)} title={(review) => review.person.name}>
      {(review) => (
        <>
          <ModelHead
            eyebrow={review.cycle.name}
            title={review.person.name}
            summary={reviewSummary(review.result)}
          />
          <ReviewCriteria criteria={review.result.criteria} />
        </>
      )}
    </PastDetail>
  )
}

const feedbackTitle = (feedback: PastFeedbackDetail) =>
  interpolate(messages.feedback.title, {
    giver: feedback.giver?.name ?? messages.anonymous,
    receiver: feedback.receiver.name,
  })

export function PastFeedbackPage({ area }: { area: PastArea }) {
  const { id = '' } = useParams()
  const load = useMemo(() => loadFeedback(id, area), [id, area])
  return (
    <PastDetail area={area} resource={useResource(load)} title={feedbackTitle}>
      {(feedback) => (
        <>
          <ModelHead
            eyebrow={messages.kind[feedback.kind]}
            title={feedbackTitle(feedback)}
            summary={formatCalendarDate(feedback.givenOn, 'long')}
          />
          <p className={feedback.text ? 'pr-text' : 'pr-text e-muted'}>
            {feedback.text ?? messages.feedback.noText}
          </p>
        </>
      )}
    </PastDetail>
  )
}

export function SurveyQuestions({ questions }: { questions: PastSurveyDetail['questions'] }) {
  return (
    <ol className="pr-questions">
      {withKeys(questions, (question) => question.text).map(({ key, item: question }) => {
        const total = question.options.reduce((sum, option) => sum + option.count, 0)
        const few = question.answered < MIN_GROUP_SIZE
        return (
          <li key={key}>
            <div>
              <h3>{question.text}</h3>
              <p className="e-muted">
                {few
                  ? interpolate(messages.survey.few, { min: MIN_GROUP_SIZE })
                  : plural(question.answered, messages.count.answers)}
              </p>
            </div>
            {few || question.kind === 'open' ? (
              <p className="e-muted">{few ? messages.survey.hidden : messages.survey.open}</p>
            ) : (
              <ul className="pr-options">
                {withKeys(question.options, (option) => option.label).map(({ key: label, item: option }) => {
                  const percent = total ? Math.round((option.count / total) * 100) : 0
                  return (
                    <li key={label}>
                      <span>{option.label}</span>
                      <span className="e-bar" aria-hidden="true">
                        <i style={{ width: `${percent}%` }} />
                      </span>
                      <span className="e-num">{percent}%</span>
                    </li>
                  )
                })}
              </ul>
            )}
            <b className="pr-score e-num">{question.score === null ? '' : oneDecimal(question.score)}</b>
          </li>
        )
      })}
    </ol>
  )
}

export function PastSurveyPage({ area }: { area: PastArea }) {
  const { id = '' } = useParams()
  const load = useMemo(() => loadSurvey(id, area), [id, area])
  return (
    <PastDetail area={area} resource={useResource(load)} title={(survey) => survey.name}>
      {(survey) => (
        <>
          <ModelHead
            eyebrow={formatRange(survey.startsOn, survey.endsOn)}
            title={survey.name}
            summary={plural(survey.answered, messages.count.answered)}
          />
          <SurveyQuestions questions={survey.questions} />
        </>
      )}
    </PastDetail>
  )
}
