import { useState } from 'react'
import type { ReviewContent } from '../../../../src/reviews/performance/model.js'
import { formatCalendarDate, interpolate, plural } from '../../i18n/format.js'
import { AiMark, AiTag } from '../../ui/ai.js'
import { Button } from '../../ui/button.js'
import { ConfirmPopover } from '../../ui/confirm-popover.js'
import { HelpTip } from '../../ui/help-tip.js'
import {
  type Draft,
  PerformanceRequestError,
  type SelfReview,
  saveSelfReview,
  signSelfReview,
} from './performance-api.js'
import { performanceMessages } from './performance-messages.js'
import { EvidenceList } from './performance-parts.js'
import {
  AskExamples,
  criterionAnchor,
  draftWithoutEvidence,
  examplesAsked,
  firstMissingLevel,
  LevelMissing,
  LevelPicker,
  missingLevels,
  showMissingLevel,
  startingContent,
  TextArea,
  useDraftFields,
} from './performance-review.js'

const text = performanceMessages.self
const reviewText = performanceMessages.review
const levelText = performanceMessages.level

export function sameAsDraft(content: ReviewContent, draft: Draft): boolean {
  return (
    content.strongest === draft.strongest &&
    content.toDevelop === draft.toDevelop &&
    content.criteria.every((criterion) => {
      const drafted = draft.criteria.find((candidate) => candidate.key === criterion.key)
      return drafted !== undefined && drafted.level === criterion.level && drafted.text === criterion.text
    })
  )
}

function selfError(error: unknown): string {
  if (error instanceof PerformanceRequestError && error.code && error.code in text.failure) {
    return text.failure[error.code as keyof typeof text.failure]
  }
  return text.failure.generic
}

export function SelfReviewCard({
  review,
  onChanged,
}: {
  review: SelfReview
  onChanged: (review: SelfReview) => void
}) {
  const model = review.cycle.model
  const [content, setContent] = useState<ReviewContent>(() => startingContent(model, review))
  const [dirty, setDirty] = useState(false)
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const { touch, aiField } = useDraftFields(review.suggestion, content)
  const readOnly = !review.canEdit

  const run = async (action: () => Promise<SelfReview>) => {
    setBusy(true)
    setError(null)
    setSaved(false)
    try {
      const next = await action()
      onChanged(next)
      return next
    } catch (caught) {
      setError(selfError(caught))
      return null
    } finally {
      setBusy(false)
    }
  }

  const change = (next: ReviewContent) => {
    setContent(next)
    setDirty(true)
    setSaved(false)
  }

  const setCriterion = (key: string, patch: Partial<ReviewContent['criteria'][number]>) =>
    change({
      ...content,
      criteria: content.criteria.map((criterion) =>
        criterion.key === key ? { ...criterion, ...patch } : criterion,
      ),
    })

  const save = async () => {
    if (await run(() => saveSelfReview(review.id, content))) {
      setDirty(false)
      setSaved(true)
    }
  }

  const [asking, setAsking] = useState(false)
  const untouched = review.suggestion !== null && sameAsDraft(content, review.suggestion)
  const sign = async () => {
    if (dirty) {
      if (!(await run(() => saveSelfReview(review.id, content)))) return
      setDirty(false)
    }
    await run(() => signSelfReview(review.id))
  }

  const missing = missingLevels(content)
  const bare = draftWithoutEvidence(review.suggestion)
  const [flagged, setFlagged] = useState<string | null>(null)
  const ready = () => {
    const key = firstMissingLevel(
      model.criteria.map((criterion) => criterion.key),
      content,
    )
    if (key === null) return true
    setFlagged(key)
    showMissingLevel(review.id, key)
    return false
  }
  return (
    <article className="pf-mine pf-self" aria-labelledby={`pf-self-${review.id}`}>
      <header className="pf-mine-head">
        <h2 id={`pf-self-${review.id}`}>
          {text.title} · {review.cycle.name}
        </h2>
        {review.suggestion && !bare && review.status === 'to_sign' ? (
          <AiTag>
            <AiMark />
            {text.tag}
          </AiTag>
        ) : null}
      </header>
      <p className="pp-note">
        {review.status === 'signed' && review.signedAt
          ? interpolate(text.signed, { date: formatCalendarDate(review.signedAt.slice(0, 10)) })
          : interpolate(bare ? text.introNoEvidence : text.intro, {
              date: formatCalendarDate(review.cycle.signBy, 'long'),
            })}
      </p>
      <ol className="pf-criteria">
        {model.criteria.map((criterion) => {
          const value = content.criteria.find((candidate) => candidate.key === criterion.key)
          const evidence =
            review.suggestion?.criteria.find((candidate) => candidate.key === criterion.key)?.evidence ?? []
          return (
            <li key={criterion.key} id={criterionAnchor(review.id, criterion.key)} className="pf-criterion">
              <div className="pf-criterion-head">
                <div>
                  <h3 className="pf-criterion-name">
                    {criterion.name}
                    <HelpTip label={criterion.name} text={criterion.detail} />
                  </h3>
                  <span className="e-muted pf-criterion-meta">
                    {performanceMessages.axis[criterion.axis]} ·{' '}
                    {plural(evidence.length, reviewText.evidence)}
                  </span>
                </div>
                <div className="pf-level">
                  {readOnly ? (
                    <span className="pf-level-tag">
                      {value?.level ? levelText[value.level] : reviewText.noLevel}
                    </span>
                  ) : (
                    <LevelPicker
                      label={interpolate(reviewText.level, { criterion: criterion.name })}
                      disabled={busy}
                      value={value?.level ?? null}
                      ai={aiField(`${criterion.key}:level`) === true}
                      onChange={(level) => {
                        touch(`${criterion.key}:level`)
                        setCriterion(criterion.key, { level })
                      }}
                    />
                  )}
                </div>
              </div>
              {flagged === criterion.key && !value?.level ? <LevelMissing /> : null}
              {!readOnly && !bare && examplesAsked(review.suggestion, criterion.key) ? (
                <AskExamples>{text.askExamples}</AskExamples>
              ) : null}
              <TextArea
                label={interpolate(text.text, { criterion: criterion.name.toLowerCase() })}
                hideLabel
                placeholder={interpolate(text.placeholder, { criterion: criterion.name.toLowerCase() })}
                value={value?.text ?? ''}
                readOnly={readOnly}
                max={1000}
                ai={aiField(`${criterion.key}:text`)}
                onChange={(next) => {
                  touch(`${criterion.key}:text`)
                  setCriterion(criterion.key, { text: next })
                }}
              />
              {evidence.length > 0 ? (
                <section aria-label={interpolate(reviewText.evidenceTitle, { criterion: criterion.name })}>
                  <EvidenceList items={evidence} />
                </section>
              ) : null}
            </li>
          )
        })}
      </ol>
      <div className="pf-closing">
        <TextArea
          label={reviewText.strongest}
          value={content.strongest}
          readOnly={readOnly}
          max={600}
          ai={aiField('strongest')}
          onChange={(next) => {
            touch('strongest')
            change({ ...content, strongest: next })
          }}
        />
        <TextArea
          label={reviewText.toDevelop}
          value={content.toDevelop}
          readOnly={readOnly}
          max={600}
          ai={aiField('toDevelop')}
          onChange={(next) => {
            touch('toDevelop')
            change({ ...content, toDevelop: next })
          }}
        />
      </div>
      {error ? (
        <p className="e-field-error" role="alert">
          {error}
        </p>
      ) : null}
      {readOnly ? null : (
        <div className="pf-actions">
          {untouched ? (
            <ConfirmPopover
              open={asking}
              onOpenChange={(open) => setAsking(open && ready())}
              trigger={
                <Button variant="primary" disabled={busy}>
                  {busy ? reviewText.working : text.sign}
                </Button>
              }
              title={text.untouched}
              text={text.untouchedText}
              confirmLabel={busy ? reviewText.working : text.signAnyway}
              cancelLabel={text.keepEditing}
              busy={busy}
              error={error}
              onConfirm={() => void sign().then(() => setAsking(false))}
            />
          ) : (
            <Button variant="primary" disabled={busy} onClick={() => ready() && void sign()}>
              {busy ? reviewText.working : text.sign}
            </Button>
          )}
          <Button disabled={busy || !dirty} onClick={save}>
            {saved ? reviewText.saved : reviewText.save}
          </Button>
          <span className="pp-note" role="status">
            {missing > 0 ? plural(missing, reviewText.missingLevels) : text.signHint}
          </span>
        </div>
      )}
    </article>
  )
}
