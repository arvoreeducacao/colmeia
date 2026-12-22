import { WarningCircle } from '@phosphor-icons/react'
import { type FormEvent, useId, useRef, useState } from 'react'
import { ApiError } from '../../api/fetch-json.js'
import { formatCalendarDate, interpolate } from '../../i18n/format.js'
import { Button } from '../../ui/button.js'
import { Checkbox } from '../../ui/checkbox.js'
import { Input, Textarea } from '../../ui/input.js'
import type { RecruitingClient } from './api/client.js'
import type {
  CodingAttempt,
  CodingDecision,
  CodingDecisionResult,
  CodingEvaluation,
  CodingReview,
  CodingReviewInput,
  CodingReviews,
} from './api/schemas.js'
import { formatCriterionScore, formatScore, localDate } from './format.js'
import { InlineCode } from './inline-code.js'
import { messages } from './messages.js'
import { firstName } from './opening-page.js'

const text = messages.coding.review

export type ReviewDraft = { scores: Record<string, string>; caught: Record<string, boolean>; comment: string }

export function parseScore(value: string): number | null | 'invalid' {
  const trimmed = value.trim().replace(',', '.')
  if (trimmed === '') return null
  if (!/^\d{1,2}(\.\d)?$/.test(trimmed)) return 'invalid'
  const score = Number(trimmed)
  return score <= 10 ? score : 'invalid'
}

export function draftFrom(attempt: CodingAttempt, review: CodingReview | undefined): ReviewDraft {
  const scores: Record<string, string> = {}
  for (const item of attempt.evaluation?.criteria ?? []) {
    const mine = review?.criteria.find((entry) => entry.label === item.label)
    scores[item.label] = mine ? formatCriterionScore(mine.score) : ''
  }
  const caught: Record<string, boolean> = {}
  for (const trap of attempt.traps) {
    caught[trap.label] = review?.traps.find((entry) => entry.label === trap.label)?.caught ?? false
  }
  return { scores, caught, comment: review?.comment ?? '' }
}

export function invalidScores(draft: ReviewDraft): string[] {
  return Object.entries(draft.scores)
    .filter(([, value]) => parseScore(value) === 'invalid')
    .map(([label]) => label)
}

export function reviewInput(draft: ReviewDraft): CodingReviewInput {
  const criteria = Object.entries(draft.scores).flatMap(([label, value]) => {
    const score = parseScore(value)
    return typeof score === 'number' ? [{ label, score }] : []
  })
  const traps = Object.entries(draft.caught).map(([label, caught]) => ({ label, caught }))
  return { criteria, traps, comment: draft.comment.trim() || null }
}

export function isFinalDecision(decision: CodingDecision | null): boolean {
  return decision === 'advance' || decision === 'reject'
}

export function canReview(
  attempt: CodingAttempt,
): attempt is CodingAttempt & { evaluation: CodingEvaluation } {
  return attempt.status === 'done' && attempt.evaluation !== null
}

function reviewAverage(review: CodingReview): number | null {
  if (review.criteria.length === 0) return null
  return review.criteria.reduce((sum, item) => sum + item.score, 0) / review.criteria.length
}

type Notice = 'saved' | 'conflict' | 'outdated' | 'failed'

function noticeOf(error: unknown): Notice {
  if (error instanceof ApiError && error.status === 409) return 'conflict'
  if (error instanceof ApiError && error.status === 422) return 'outdated'
  return 'failed'
}

function DecisionLine({ attempt, viewerId }: { attempt: CodingAttempt; viewerId: string }) {
  if (!attempt.decision || !attempt.decidedAt) return null
  const day = formatCalendarDate(localDate(new Date(attempt.decidedAt)))
  const forms = attempt.decidedBy === viewerId ? text.decidedByYou : text.decided
  return (
    <p className="rc-review-decided" role="status">
      {interpolate(forms[attempt.decision], { day })}
    </p>
  )
}

export function OtherReviews({ reviews, total }: { reviews: CodingReview[]; total: number }) {
  const titleId = useId()
  if (reviews.length === 0) return null
  return (
    <section className="rc-review-others" aria-labelledby={titleId}>
      <h3 id={titleId} className="rc-brief-label">
        {text.others}
      </h3>
      <ul>
        {reviews.map((review) => {
          const average = reviewAverage(review)
          const caught = review.traps.filter((trap) => trap.caught).length
          return (
            <li key={review.reviewerId}>
              <p className="rc-review-other-head">
                <b>{review.reviewerName ?? text.someone}</b>
                {average === null ? null : (
                  <span className="e-num">
                    {' '}
                    · {interpolate(text.average, { score: formatScore(average) })}
                  </span>
                )}
                {total > 0 ? (
                  <span className="e-num"> · {interpolate(text.caught, { count: caught, total })}</span>
                ) : null}
              </p>
              {review.comment ? <p className="rc-review-other-comment">{review.comment}</p> : null}
            </li>
          )
        })}
      </ul>
    </section>
  )
}

export function CodingReviewForm({
  attempt,
  candidateName,
  viewerId,
  client,
  onReviewed,
  onDecided,
}: {
  attempt: CodingAttempt & { evaluation: CodingEvaluation }
  candidateName: string
  viewerId: string
  client: Pick<RecruitingClient, 'reviewCodingAttempt' | 'decideCodingAttempt'>
  onReviewed: (reviews: CodingReviews) => void
  onDecided: (result: CodingDecisionResult) => void
}) {
  const mine = attempt.reviews.find((review) => review.reviewerId === viewerId)
  const [draft, setDraft] = useState<ReviewDraft>(() => draftFrom(attempt, mine))
  const [busy, setBusy] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [notice, setNotice] = useState<Notice | null>(null)
  const [showErrors, setShowErrors] = useState(false)
  const form = useRef<HTMLFormElement>(null)
  const titleId = useId()
  const helpId = useId()
  const trapsId = useId()
  const commentId = useId()
  const commentHintId = useId()
  const noticeId = useId()
  const fieldId = useId()
  const invalid = new Set(invalidScores(draft))
  const final = isFinalDecision(attempt.decision)
  const criteria = attempt.evaluation.criteria

  const change = (next: ReviewDraft) => {
    setDraft(next)
    if (notice === 'saved') setNotice(null)
  }

  const blocked = () => {
    if (invalid.size === 0) return false
    setShowErrors(true)
    const first = criteria.findIndex((item) => invalid.has(item.label))
    form.current?.querySelector<HTMLInputElement>(`[id="${fieldId}-${first}"]`)?.focus()
    return true
  }

  const save = async () => {
    const input = reviewInput(draft)
    const empty =
      input.criteria.length === 0 && input.comment === null && !input.traps.some((trap) => trap.caught)
    if (empty && !mine) return
    onReviewed(await client.reviewCodingAttempt(attempt.id, input))
  }

  const run = async (decision: CodingDecision | null) => {
    setBusy(true)
    setNotice(null)
    try {
      await save()
      if (decision) {
        onDecided(await client.decideCodingAttempt(attempt.id, decision))
      } else {
        setNotice('saved')
      }
    } catch (error) {
      setNotice(noticeOf(error))
    } finally {
      setBusy(false)
      setConfirming(false)
    }
  }

  const ask = (decision: CodingDecision | null) => {
    if (blocked()) return
    if (decision === 'reject') {
      setConfirming(true)
      return
    }
    void run(decision)
  }

  const submit = (event: FormEvent) => {
    event.preventDefault()
    ask(null)
  }

  return (
    <form
      ref={form}
      className="rc-review"
      aria-labelledby={titleId}
      aria-describedby={helpId}
      onSubmit={submit}
    >
      <div className="rc-review-intro">
        <h3 id={titleId} className="rc-review-title">
          {text.title}
        </h3>
        <p id={helpId} className="rc-review-help">
          {text.help}
        </p>
      </div>
      {criteria.length > 0 ? (
        <div className="rc-review-criteria">
          <p className="rc-review-row rc-review-head" aria-hidden="true">
            <span>{text.criterion}</span>
            <span>{text.ai}</span>
            <span>{text.you}</span>
          </p>
          <ul>
            {criteria.map((item, index) => {
              const inputId = `${fieldId}-${index}`
              const errorId = `${inputId}-error`
              const whyId = `${inputId}-why`
              const wrong = showErrors && invalid.has(item.label)
              return (
                <li key={item.label} className="rc-review-item">
                  <div className="rc-review-row">
                    <label htmlFor={inputId} className="rc-review-label">
                      <span className="rc-review-name">{item.label}</span>
                      <span className="rc-review-ai-inline e-num" aria-hidden="true">
                        {text.ai} {formatCriterionScore(item.score)}
                      </span>
                      {item.comment ? (
                        <span id={whyId} className="rc-review-why">
                          <InlineCode text={item.comment} />
                        </span>
                      ) : null}
                    </label>
                    <span className="rc-review-ai e-num" aria-hidden="true">
                      {formatCriterionScore(item.score)}
                    </span>
                    <Input
                      id={inputId}
                      className="rc-review-score e-num"
                      inputMode="decimal"
                      autoComplete="off"
                      maxLength={4}
                      placeholder={text.scorePlaceholder}
                      aria-label={interpolate(text.scoreFor, {
                        label: item.label,
                        score: formatCriterionScore(item.score),
                      })}
                      aria-invalid={wrong ? true : undefined}
                      aria-describedby={
                        [item.comment ? whyId : null, wrong ? errorId : null].filter(Boolean).join(' ') ||
                        undefined
                      }
                      value={draft.scores[item.label] ?? ''}
                      disabled={busy}
                      onChange={(event) =>
                        change({ ...draft, scores: { ...draft.scores, [item.label]: event.target.value } })
                      }
                    />
                  </div>
                  {wrong ? (
                    <p id={errorId} className="e-field-error">
                      <WarningCircle aria-hidden="true" />
                      {text.scoreInvalid}
                    </p>
                  ) : null}
                </li>
              )
            })}
          </ul>
        </div>
      ) : null}
      {attempt.traps.length > 0 ? (
        <fieldset className="rc-review-traps" aria-describedby={trapsId}>
          <legend className="rc-brief-label">{text.traps}</legend>
          <p id={trapsId} className="rc-review-help">
            {text.trapsHelp}
          </p>
          <ul>
            {attempt.traps.map((trap, index) => {
              const descriptionId = `${fieldId}-trap-${index}`
              return (
                <li key={trap.label}>
                  <Checkbox
                    checked={draft.caught[trap.label] ?? false}
                    disabled={busy}
                    aria-describedby={trap.description ? descriptionId : undefined}
                    onChange={(caught) =>
                      change({ ...draft, caught: { ...draft.caught, [trap.label]: caught } })
                    }
                  >
                    {trap.label}
                  </Checkbox>
                  {trap.description ? (
                    <p id={descriptionId} className="rc-review-trap-why">
                      {trap.description}
                    </p>
                  ) : null}
                </li>
              )
            })}
          </ul>
        </fieldset>
      ) : null}
      <div className="rc-review-comment">
        <label htmlFor={commentId} className="rc-brief-label">
          {text.comment}
        </label>
        <Textarea
          id={commentId}
          rows={4}
          maxLength={10_000}
          aria-describedby={commentHintId}
          value={draft.comment}
          disabled={busy}
          onChange={(event) => change({ ...draft, comment: event.target.value })}
        />
        <p id={commentHintId} className="rc-review-help">
          {text.commentHint}
        </p>
      </div>
      <DecisionLine attempt={attempt} viewerId={viewerId} />
      {notice ? (
        <p
          id={noticeId}
          className={notice === 'saved' ? 'rc-review-notice' : 'rc-review-notice bad'}
          role={notice === 'saved' ? 'status' : 'alert'}
        >
          {notice === 'saved' ? null : <WarningCircle className="rc-review-notice-icon" aria-hidden="true" />}
          {text[notice]}
        </p>
      ) : null}
      {confirming ? (
        <fieldset className="rc-confirm rc-review-actions">
          <legend className="rc-confirm-text">
            {interpolate(text.confirmReject, { name: firstName(candidateName) })}
          </legend>
          <Button variant="primary" disabled={busy} onClick={() => void run('reject')}>
            {text.confirm}
          </Button>
          <Button disabled={busy} onClick={() => setConfirming(false)}>
            {text.cancel}
          </Button>
        </fieldset>
      ) : final ? (
        <div className="rc-review-actions">
          <Button type="submit" variant="primary" disabled={busy}>
            {text.save}
          </Button>
        </div>
      ) : (
        <div className="rc-review-actions">
          <Button variant="primary" disabled={busy} onClick={() => ask('advance')}>
            {text.advance}
          </Button>
          <Button disabled={busy} onClick={() => ask('talk')}>
            {text.talk}
          </Button>
          <Button disabled={busy} onClick={() => ask('reject')}>
            {text.reject}
          </Button>
          <Button variant="quiet" className="rc-review-hold" disabled={busy} onClick={() => ask(null)}>
            {text.saveUndecided}
          </Button>
        </div>
      )}
    </form>
  )
}
