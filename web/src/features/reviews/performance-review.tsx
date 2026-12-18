import { WarningCircle } from '@phosphor-icons/react'
import { useId, useState } from 'react'
import {
  type Level,
  levels,
  type ReviewContent,
  type ReviewModel,
} from '../../../../src/reviews/performance/model.js'
import { formatCalendarDate, interpolate, plural } from '../../i18n/format.js'
import { AiMark, prefersReducedMotion } from '../../ui/ai.js'
import { AiBuilding, type AiBuildingSection, AiBuildingSections } from '../../ui/ai-building.js'
import { useAutoGrow } from '../../ui/auto-grow.js'
import { Avatar } from '../../ui/avatar.js'
import { Button } from '../../ui/button.js'
import { AllSaved } from '../../ui/all-saved.js'
import { ChoiceGroup } from '../../ui/choice-group.js'
import { ConfirmPopover } from '../../ui/confirm-popover.js'
import { HelpTip } from '../../ui/help-tip.js'
import { tenure } from '../people/format.js'
import {
  type Cell,
  calibrateReview,
  closeReview,
  type Draft,
  PerformanceRequestError,
  type Review,
  saveReview,
  signReview,
} from './performance-api.js'
import { performanceMessages } from './performance-messages.js'
import { EvidenceList, NineBox } from './performance-parts.js'

const text = performanceMessages.review
const levelText = performanceMessages.level

export function startingContent(
  model: ReviewModel,
  review: Pick<Review, 'content' | 'suggestion'>,
): ReviewContent {
  const source = review.content ?? review.suggestion
  return {
    criteria: model.criteria.map((criterion) => {
      const found = source?.criteria.find((candidate) => candidate.key === criterion.key)
      return { key: criterion.key, level: found?.level ?? null, text: found?.text ?? '' }
    }),
    strongest: source?.strongest ?? '',
    toDevelop: source?.toDevelop ?? '',
  }
}

export type DraftField = `${string}:level` | `${string}:text` | 'strongest' | 'toDevelop'

export function aiWrote(
  draft: Draft | null,
  content: ReviewContent,
  touched: ReadonlySet<string>,
  field: DraftField,
): boolean {
  if (!draft || touched.has(field)) return false
  if (field === 'strongest') return draft.strongest !== '' && content.strongest === draft.strongest
  if (field === 'toDevelop') return draft.toDevelop !== '' && content.toDevelop === draft.toDevelop
  const [key, part] = field.split(':') as [string, 'level' | 'text']
  const suggested = draft.criteria.find((criterion) => criterion.key === key)
  const current = content.criteria.find((criterion) => criterion.key === key)
  if (!suggested || !current) return false
  return part === 'level'
    ? suggested.level !== null && current.level === suggested.level
    : suggested.text !== '' && current.text === suggested.text
}

export const examplesAsked = (draft: Draft | null, key: string) => {
  const suggested = draft?.criteria.find((criterion) => criterion.key === key)
  return suggested !== undefined && suggested.level === null && suggested.evidence.length === 0
}

export const draftWithoutEvidence = (draft: Draft | null) =>
  draft !== null &&
  draft.criteria.length > 0 &&
  draft.criteria.every((criterion) => criterion.level === null && criterion.evidence.length === 0)

export function AskExamples({ children }: { children: string }) {
  return (
    <p className="pf-ask-examples">
      <AiMark />
      {children}
    </p>
  )
}

export const missingLevels = (content: ReviewContent) =>
  content.criteria.filter((criterion) => criterion.level === null).length

const reviewSideBlueprint: readonly AiBuildingSection[] = [
  {
    key: 'grid',
    blocks: [
      { kind: 'heading', width: 40 },
      { kind: 'field', height: 220 },
      { kind: 'text', lines: 2 },
    ],
  },
]

export function reviewBlueprint(criteria: number): AiBuildingSection[] {
  const shown = Math.max(1, Math.min(criteria, 6))
  return [
    ...Array.from({ length: shown }, (_, index) => ({
      key: `criterion-${String(index)}`,
      blocks: [
        { kind: 'head', control: 210 },
        { kind: 'field', height: 76 },
        { kind: 'field', height: 52 },
      ] as const,
    })),
    {
      key: 'closing',
      blocks: [
        { kind: 'field', height: 72 },
        { kind: 'field', height: 72 },
      ],
    },
  ]
}

export function firstMissingLevel(keys: readonly string[], content: ReviewContent): string | null {
  return (
    keys.find((key) => content.criteria.find((criterion) => criterion.key === key)?.level == null) ?? null
  )
}

export const criterionAnchor = (reviewId: string, key: string) => `pf-criterion-${reviewId}-${key}`

export function showMissingLevel(reviewId: string, key: string) {
  const target = document.getElementById(criterionAnchor(reviewId, key))
  target?.scrollIntoView({ block: 'center', behavior: prefersReducedMotion() ? 'auto' : 'smooth' })
  target?.querySelector<HTMLElement>('input, button')?.focus({ preventScroll: true })
}

export function LevelMissing() {
  return (
    <p className="e-field-error pf-level-missing" role="alert">
      <WarningCircle weight="fill" aria-hidden="true" />
      {text.pickLevel}
    </p>
  )
}

export function requestError(error: unknown): string {
  if (error instanceof PerformanceRequestError && error.code && error.code in text.failure) {
    return text.failure[error.code as keyof typeof text.failure]
  }
  return text.failure.generic
}

const shortMoment = (value: string) => formatCalendarDate(value.slice(0, 10))

export function useDraftFields(draft: Draft | null, content: ReviewContent) {
  const [touched, setTouched] = useState<ReadonlySet<string>>(() => new Set())
  const touch = (field: DraftField) =>
    setTouched((current) => (current.has(field) ? current : new Set([...current, field])))
  const aiField = (field: DraftField) => (draft ? aiWrote(draft, content, touched, field) : null)
  return { touch, aiField }
}

export function LevelPicker({
  label,
  value,
  ai,
  disabled,
  onChange,
}: {
  label: string
  value: Level | null
  ai: boolean
  disabled: boolean
  onChange: (level: Level) => void
}) {
  return (
    <ChoiceGroup
      label={label}
      className="pf-levels"
      disabled={disabled}
      value={(value ?? '') as Level}
      choices={levels.map((level) => ({
        id: level,
        label: levelText[level],
        mark:
          ai && level === value ? (
            <span className="pf-ai-chosen" title={text.aiChose}>
              <AiMark />
              <span className="e-visually-hidden">{text.aiChose}</span>
            </span>
          ) : undefined,
      }))}
      onChange={onChange}
    />
  )
}

const firstNameOf = (name: string) => name.trim().split(/\s+/)[0] ?? ''

export function TextArea({
  label,
  value,
  onChange,
  readOnly,
  rows = 3,
  max,
  hideLabel,
  ai = null,
  placeholder,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  readOnly: boolean
  rows?: number
  max: number
  hideLabel?: boolean
  ai?: boolean | null
  placeholder?: string
}) {
  const id = useId()
  const grow = useAutoGrow(value)
  if (readOnly) {
    return (
      <div className="pf-read">
        <span className={hideLabel ? 'e-visually-hidden' : 'pf-label'}>{label}</span>
        <p>{value || <span className="e-muted">{text.noLevel}</span>}</p>
      </div>
    )
  }
  const field = (
    <textarea
      ref={grow}
      id={id}
      className={ai === null ? 'pf-textarea' : 'pf-textarea e-ai-wash'}
      rows={rows}
      maxLength={max}
      value={value}
      placeholder={placeholder}
      aria-describedby={ai ? `${id}-ai` : undefined}
      onChange={(event) => onChange(event.target.value)}
    />
  )
  return (
    <div className="e-field">
      <label className={hideLabel ? 'e-visually-hidden' : 'e-label'} htmlFor={id}>
        {label}
      </label>
      {ai === null ? (
        field
      ) : (
        <div className={ai ? 'pf-ai-field e-ai-draft' : 'pf-ai-field e-ai-draft is-owned'}>
          {field}
          <span className="pf-ai-caption" id={`${id}-ai`} aria-hidden={ai ? undefined : true}>
            <AiMark />
            {text.aiWrote}
          </span>
        </div>
      )}
    </div>
  )
}

function Person({ review, today }: { review: Review; today: string }) {
  const person = review.person
  if (!person) return null
  const meta = [
    [person.positionTitle, person.teamName].filter(Boolean).join(' em '),
    person.startDate ? interpolate(text.tenure, { tenure: tenure(person.startDate, today) }) : null,
  ]
    .filter(Boolean)
    .join(', ')
  return (
    <div className="pf-person">
      <Avatar name={person.name} personId={person.id} size="lg" />
      <div>
        <h2 className="e-h1 pf-person-name">{person.name}</h2>
        {meta ? <p className="e-muted">{meta}</p> : null}
      </div>
    </div>
  )
}

function SelfSaid({ content, criterionKey }: { content: ReviewContent | null; criterionKey: string }) {
  const said = content?.criteria.find((criterion) => criterion.key === criterionKey)
  if (!said) return null
  return (
    <div className="pf-self-said">
      <span className="pf-label">
        {interpolate(text.selfSaid, { level: said.level ? levelText[said.level] : text.noLevel })}
      </span>
      {said.text ? <p>{said.text}</p> : null}
    </div>
  )
}

function SelfClosing({ review }: { review: Review }) {
  const self = review.selfReview
  if (!self) return null
  return (
    <section className="pf-self-closing" aria-labelledby={`pf-self-${review.id}`}>
      <h3 className="pf-label" id={`pf-self-${review.id}`}>
        {interpolate(text.selfTitle, { name: review.person?.name ?? '' })}
        {self.signedAt ? (
          <span className="e-muted">
            {' '}
            · {interpolate(text.selfSignedOn, { date: shortMoment(self.signedAt) })}
          </span>
        ) : null}
      </h3>
      <div className="pf-closing">
        <div className="pf-read">
          <span className="pf-label">{text.strongest}</span>
          <p>{self.content.strongest}</p>
        </div>
        <div className="pf-read">
          <span className="pf-label">{text.toDevelop}</span>
          <p>{self.content.toDevelop}</p>
        </div>
      </div>
    </section>
  )
}

function Trail({ review }: { review: Review }) {
  const lines = [
    review.signedBy && review.signedAt
      ? interpolate(text.signedBy, { name: review.signedBy.name, date: shortMoment(review.signedAt) })
      : null,
    review.calibratedBy && review.calibratedAt
      ? interpolate(text.calibratedBy, {
          name: review.calibratedBy.name,
          date: shortMoment(review.calibratedAt),
        })
      : null,
    review.closedAt ? interpolate(text.closedOn, { date: shortMoment(review.closedAt) }) : null,
  ].filter(Boolean)
  if (lines.length === 0) return null
  return <p className="pp-note">{lines.join(' · ')}</p>
}

export function ReviewPanel({
  review,
  today,
  onChanged,
}: {
  review: Review
  today: string
  onChanged: (review: Review) => void
}) {
  const model = review.cycle.model
  const [content, setContent] = useState(() => startingContent(model, review))
  const [dirty, setDirty] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [asking, setAsking] = useState(false)
  const [flagged, setFlagged] = useState<string | null>(null)
  const { touch, aiField } = useDraftFields(review.suggestion, content)
  const self = review.selfReview?.content ?? null
  const askToSign = (open: boolean) => {
    if (!open) return setAsking(false)
    const key = firstMissingLevel(
      model.criteria.map((criterion) => criterion.key),
      content,
    )
    if (key === null) return setAsking(true)
    setFlagged(key)
    showMissingLevel(review.id, key)
  }

  const run = async (action: () => Promise<Review>) => {
    setBusy(true)
    setError(null)
    try {
      const next = await action()
      onChanged(next)
      return next
    } catch (caught) {
      setError(requestError(caught))
      return null
    } finally {
      setBusy(false)
    }
  }

  const change = (next: ReviewContent) => {
    setContent(next)
    setDirty(true)
  }

  const setCriterion = (key: string, patch: Partial<ReviewContent['criteria'][number]>) =>
    change({
      ...content,
      criteria: content.criteria.map((criterion) =>
        criterion.key === key ? { ...criterion, ...patch } : criterion,
      ),
    })

  const save = async () => {
    const next = await run(() => saveReview(review.id, content))
    if (next) {
      setDirty(false)
    }
  }

  const sign = async () => {
    if (dirty) {
      const next = await run(() => saveReview(review.id, content))
      if (!next) return
      setDirty(false)
    }
    await run(() => signReview(review.id))
  }

  const missing = missingLevels(content)
  const readOnly = !review.canEdit
  const bare = draftWithoutEvidence(review.suggestion)

  if (review.status === 'excluded') {
    return (
      <div className="pf-review">
        <Person review={review} today={today} />
        <p className="pp-note">
          {interpolate(text.excluded, {
            reason: review.excludedReason
              ? performanceMessages.excludedReason[review.excludedReason].toLowerCase()
              : '',
          })}
        </p>
      </div>
    )
  }

  if (review.status === 'drafting') {
    return (
      <div className="pf-review-wrap">
        <div className="pf-review">
          <Person review={review} today={today} />
          <AiBuilding label={text.drafting} sections={reviewBlueprint(model.criteria.length)} />
        </div>
        <aside className="pf-side" aria-hidden="true">
          <AiBuildingSections sections={reviewSideBlueprint} offset={2} />
        </aside>
      </div>
    )
  }

  return (
    <div className="pf-review-wrap">
      <div className="pf-review">
        <Person review={review} today={today} />
        {review.suggestion ? null : <p className="pp-note">{text.noDraft}</p>}
        {!readOnly && bare ? <AskExamples>{text.noEvidence}</AskExamples> : null}
        {review.selfStatus === 'drafting' || review.selfStatus === 'to_sign' ? (
          <p className="pp-note">{text.selfPending[review.selfStatus]}</p>
        ) : null}
        <h3 className="e-visually-hidden">{text.criteria}</h3>
        <ol className="pf-criteria">
          {model.criteria.map((criterion) => {
            const value = content.criteria.find((candidate) => candidate.key === criterion.key)
            const suggested = review.suggestion?.criteria.find((candidate) => candidate.key === criterion.key)
            const differs = suggested?.level && value?.level && suggested.level !== value.level
            const aiLevel = aiField(`${criterion.key}:level`) === true
            const evidence = suggested?.evidence ?? []
            return (
              <li key={criterion.key} id={criterionAnchor(review.id, criterion.key)} className="pf-criterion">
                <div className="pf-criterion-head">
                  <div>
                    <h4 className="pf-criterion-name">
                      {criterion.name}
                      <HelpTip label={criterion.name} text={criterion.detail} />
                    </h4>
                    <span className="e-muted pf-criterion-meta">
                      {performanceMessages.axis[criterion.axis]} · {plural(evidence.length, text.evidence)}
                    </span>
                  </div>
                  <div className="pf-level">
                    {readOnly ? (
                      <span className="pf-level-tag">
                        {value?.level ? levelText[value.level] : text.noLevel}
                      </span>
                    ) : (
                      <LevelPicker
                        label={interpolate(text.level, { criterion: criterion.name })}
                        disabled={busy}
                        value={value?.level ?? null}
                        ai={aiLevel}
                        onChange={(level) => {
                          touch(`${criterion.key}:level`)
                          setCriterion(criterion.key, { level })
                        }}
                      />
                    )}
                    {differs && suggested?.level ? (
                      <span className="pf-ai-said">
                        {interpolate(text.aiSuggested, { level: levelText[suggested.level] })}
                      </span>
                    ) : null}
                  </div>
                </div>
                {flagged === criterion.key && !value?.level ? <LevelMissing /> : null}
                {!readOnly && !bare && examplesAsked(review.suggestion, criterion.key) ? (
                  <AskExamples>{text.askExamples}</AskExamples>
                ) : null}
                <TextArea
                  label={interpolate(text.text, { criterion: criterion.name })}
                  hideLabel
                  placeholder={interpolate(text.placeholder, {
                    name: firstNameOf(review.person?.name ?? ''),
                    criterion: criterion.name.toLowerCase(),
                  })}
                  value={value?.text ?? ''}
                  readOnly={readOnly}
                  max={1000}
                  ai={aiField(`${criterion.key}:text`)}
                  onChange={(next) => {
                    touch(`${criterion.key}:text`)
                    setCriterion(criterion.key, { text: next })
                  }}
                />
                <SelfSaid content={self} criterionKey={criterion.key} />
                {evidence.length > 0 ? (
                  <section aria-label={interpolate(text.evidenceTitle, { criterion: criterion.name })}>
                    <EvidenceList items={evidence} />
                  </section>
                ) : null}
              </li>
            )
          })}
        </ol>
        <div className="pf-closing">
          <TextArea
            label={text.strongest}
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
            label={text.toDevelop}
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
        <SelfClosing review={review} />
        <Trail review={review} />
        {error ? (
          <p className="e-field-error" role="alert">
            {error}
          </p>
        ) : null}
        {review.canEdit || review.canSign ? (
          <div className="pf-actions">
            {review.canSign ? (
              <ConfirmPopover
                open={asking}
                onOpenChange={askToSign}
                trigger={
                  <Button variant="primary" disabled={busy}>
                    {busy ? text.working : text.sign}
                  </Button>
                }
                title={interpolate(text.signConfirm, { name: review.person?.name ?? '' })}
                text={text.signConfirmText}
                confirmLabel={busy ? text.working : text.signAnyway}
                cancelLabel={text.keepEditing}
                busy={busy}
                error={error}
                onConfirm={() => void sign().then(() => setAsking(false))}
              />
            ) : null}
            {review.canEdit ? (
              dirty || busy ? (
                <Button disabled={busy} onClick={save}>
                  {text.save}
                </Button>
              ) : (
                <AllSaved />
              )
            ) : null}
            <span className="pp-note" role="status">
              {missing > 0 ? plural(missing, text.missingLevels) : text.signHint}
            </span>
          </div>
        ) : null}
      </div>
      <aside className="pf-side">
        <Calibration review={review} onChanged={onChanged} />
      </aside>
    </div>
  )
}

function Calibration({ review, onChanged }: { review: Review; onChanged: (review: Review) => void }) {
  const t = performanceMessages.nineBox
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const act = async (action: () => Promise<Review>) => {
    setBusy(true)
    setError(null)
    try {
      onChanged(await action())
    } catch (caught) {
      setError(requestError(caught))
    } finally {
      setBusy(false)
    }
  }
  const pick = review.canCalibrate ? (cell: Cell) => act(() => calibrateReview(review.id, cell)) : undefined
  const cycle = review.cycle
  return (
    <>
      <NineBox
        proposed={review.placement.proposed}
        calibrated={review.placement.calibrated}
        onPick={pick}
        disabled={busy}
      />
      {error ? (
        <p className="e-field-error" role="alert">
          {error}
        </p>
      ) : null}
      {review.canClose ? (
        <div className="pf-side-actions">
          <Button variant="primary" disabled={busy} onClick={() => act(() => closeReview(review.id))}>
            {t.close}
          </Button>
          <p className="pp-note">{t.closeHint}</p>
        </div>
      ) : null}
      <section className="pf-dates" aria-label={t.dates}>
        <h3 className="pf-side-h">{t.dates}</h3>
        <dl>
          <div>
            <dt>{performanceMessages.cycle.steps.calibration}</dt>
            <dd className="e-num">{formatCalendarDate(cycle.calibrationOn)}</dd>
          </div>
          <div>
            <dt>{performanceMessages.cycle.steps.conversations}</dt>
            <dd className="e-num">
              {interpolate(performanceMessages.cycle.steps.until, {
                date: formatCalendarDate(cycle.conversationsBy),
              })}
            </dd>
          </div>
        </dl>
      </section>
    </>
  )
}
