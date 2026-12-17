import { useCallback, useState } from 'react'
import { useNavigate } from 'react-router'
import { useResource } from '../../api/use-resource.js'
import { formatCalendarDate, interpolate, plural } from '../../i18n/format.js'
import { AiMark, AiTag } from '../../ui/ai.js'
import { Button } from '../../ui/button.js'
import { ConfirmPopover } from '../../ui/confirm-popover.js'
import {
  type CalibrationSuggestion,
  type Cell,
  type CycleDetail,
  calibrateReview,
  createCycle,
  loadCalibration,
  loadProposal,
  openCycle,
  type Proposal,
  type Review,
} from './performance-api.js'
import { performanceMessages } from './performance-messages.js'

const text = performanceMessages.agent

const cellText = (cell: Cell) =>
  interpolate(text.cell, {
    performance: performanceMessages.level[cell.performance].toLowerCase(),
    culture: performanceMessages.level[cell.culture].toLowerCase(),
  })

export const proposalName = (proposal: Proposal) => interpolate(text.proposal.name, { year: proposal.year })

export const proposalInput = (proposal: Proposal) => ({
  name: proposalName(proposal),
  periodStart: proposal.periodStart,
  periodEnd: proposal.periodEnd,
  signBy: proposal.signBy,
  calibrationOn: proposal.calibrationOn,
  conversationsBy: proposal.conversationsBy,
  minTenureDays: proposal.minTenureDays,
  model: proposal.model,
})

export function excludedLine(proposal: Proposal): string | null {
  const parts = (['too_new', 'probation', 'no_leader'] as const)
    .filter((reason) => proposal.preview.excluded[reason] > 0)
    .map((reason) => plural(proposal.preview.excluded[reason], text.proposal.excluded[reason]))
  return parts.length ? interpolate(text.proposal.out, { parts: parts.join(', ') }) : null
}

export function ProposalCard({ proposal, today }: { proposal: Proposal; today: string }) {
  const navigate = useNavigate()
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState<'open' | 'adjust' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const run = async (mode: 'open' | 'adjust') => {
    setBusy(mode)
    setError(null)
    try {
      const cycle = await createCycle(proposalInput(proposal))
      if (mode === 'open') {
        await openCycle(cycle.id)
        navigate(`/reviews/cycles/${cycle.id}`)
      } else {
        navigate(`/reviews/cycles/${cycle.id}/edit`)
      }
    } catch {
      setError(text.proposal.failure)
      setBusy(null)
    }
  }
  const out = excludedLine(proposal)
  return (
    <section className="pf-agent" aria-labelledby="pf-proposal-title">
      <header className="pf-agent-head">
        <AiMark />
        <AiTag>{text.proposal.tag}</AiTag>
      </header>
      <h2 className="pf-agent-title" id="pf-proposal-title">
        {proposalName(proposal)}
      </h2>
      <p className="pf-agent-text">
        {interpolate(text.proposal.summary, {
          start: formatCalendarDate(proposal.periodStart, 'long'),
          end: formatCalendarDate(proposal.periodEnd, 'long'),
          people: plural(proposal.preview.inCycle, text.proposal.people),
          leaders: plural(proposal.preview.reviewers, text.proposal.leaders),
        })}
        {out ? ` ${out}` : ''}
      </p>
      <dl className="pf-agent-dates">
        <div className="pf-agent-date">
          <dt>{text.proposal.signBy}</dt>
          <dd className="e-num">{formatCalendarDate(proposal.signBy)}</dd>
        </div>
        <div className="pf-agent-date">
          <dt>{text.proposal.calibrationOn}</dt>
          <dd className="e-num">{formatCalendarDate(proposal.calibrationOn)}</dd>
        </div>
        <div className="pf-agent-date">
          <dt>{text.proposal.conversationsBy}</dt>
          <dd className="e-num">{formatCalendarDate(proposal.conversationsBy)}</dd>
        </div>
      </dl>
      <p className="pf-agent-note">
        {proposal.basedOn
          ? interpolate(text.proposal.basedOn, { name: proposal.basedOn.name })
          : text.proposal.starter}{' '}
        {proposal.opensOn > today
          ? interpolate(text.proposal.early, { date: formatCalendarDate(proposal.opensOn) })
          : null}
      </p>
      {error ? (
        <p className="e-field-error" role="alert">
          {error}
        </p>
      ) : null}
      <div className="pf-actions">
        <ConfirmPopover
          open={asking}
          onOpenChange={setAsking}
          trigger={
            <Button variant="primary" disabled={busy !== null}>
              {text.proposal.open}
            </Button>
          }
          title={text.proposal.confirmTitle}
          text={text.proposal.confirmText}
          confirmLabel={busy === 'open' ? text.working : text.proposal.confirm}
          cancelLabel={text.back}
          busy={busy === 'open'}
          error={error}
          onConfirm={() => void run('open')}
        />
        <Button disabled={busy !== null} onClick={() => void run('adjust')}>
          {busy === 'adjust' ? text.working : text.proposal.adjust}
        </Button>
      </div>
    </section>
  )
}

export function ProposalSlot({ today }: { today: string }) {
  const resource = useResource(loadProposal)
  if (resource.status !== 'ready' || !resource.data.proposal) return null
  return <ProposalCard proposal={resource.data.proposal} today={today} />
}

export function suggestionLine(suggestion: CalibrationSuggestion, cycle: CycleDetail): string {
  const name = (id: string) => cycle.reviews.find((row) => row.id === id)?.person?.name ?? text.someone
  if (suggestion.kind === 'leader_skew') {
    const leader = cycle.reviews.find((row) => row.reviewer?.id === suggestion.reviewerId)?.reviewer?.name
    const count = suggestion.reviewIds.length
    return suggestion.cell
      ? interpolate(text.calibration.sameCell, {
          leader: leader ?? text.someone,
          people: plural(count, text.calibration.people),
          cell: cellText(suggestion.cell),
        })
      : interpolate(text.calibration.skew, {
          leader: leader ?? text.someone,
          share: Math.round(suggestion.share * 100),
        })
  }
  const line = suggestion.kind === 'off_evidence' ? text.calibration.offEvidence : text.calibration.noEvidence
  return interpolate(line, {
    name: name(suggestion.reviewIds[0] ?? ''),
    proposed: cellText(suggestion.proposed),
    suggested: cellText(suggestion.suggested),
  })
}

function SuggestionItem({
  suggestion,
  cycle,
  onSee,
  onApplied,
}: {
  suggestion: CalibrationSuggestion
  cycle: CycleDetail
  onSee: (reviewId: string) => void
  onApplied: (review: Review) => void
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const first = suggestion.reviewIds[0]
  const apply = async () => {
    if (suggestion.kind === 'leader_skew' || !first) return
    setBusy(true)
    setError(null)
    try {
      onApplied(await calibrateReview(first, suggestion.suggested))
    } catch {
      setError(text.calibration.failure)
    } finally {
      setBusy(false)
    }
  }
  return (
    <li className="pf-suggestion">
      <p>{suggestionLine(suggestion, cycle)}</p>
      {error ? (
        <p className="e-field-error" role="alert">
          {error}
        </p>
      ) : null}
      <div className="pf-suggestion-actions">
        {suggestion.kind === 'leader_skew' ? null : (
          <Button size="sm" variant="primary" disabled={busy} onClick={() => void apply()}>
            {busy ? text.working : text.calibration.apply}
          </Button>
        )}
        {first ? (
          <Button size="sm" disabled={busy} onClick={() => onSee(first)}>
            {text.calibration.see}
          </Button>
        ) : null}
      </div>
    </li>
  )
}

export function CalibrationPanel({
  cycle,
  onSee,
  onApplied,
}: {
  cycle: CycleDetail
  onSee: (reviewId: string) => void
  onApplied: (review: Review) => void
}) {
  const [round, setRound] = useState(0)
  const load = useCallback(
    (signal: AbortSignal) => {
      void round
      return loadCalibration(cycle.id)(signal)
    },
    [cycle.id, round],
  )
  const resource = useResource(load)
  if (resource.status !== 'ready' || resource.data.length === 0) return null
  return (
    <section className="pf-agent pf-agent-inline" aria-labelledby="pf-calibration-title">
      <header className="pf-agent-head">
        <AiMark />
        <h2 className="pf-agent-title" id="pf-calibration-title">
          {plural(resource.data.length, text.calibration.title)}
        </h2>
      </header>
      <p className="pf-agent-note">{text.calibration.help}</p>
      <ul className="pf-suggestions">
        {resource.data.map((suggestion) => (
          <SuggestionItem
            key={`${suggestion.kind}-${suggestion.reviewIds.join('-')}`}
            suggestion={suggestion}
            cycle={cycle}
            onSee={onSee}
            onApplied={(review) => {
              onApplied(review)
              setRound((current) => current + 1)
            }}
          />
        ))}
      </ul>
    </section>
  )
}

export function LateLine({ cycle }: { cycle: CycleDetail }) {
  if (cycle.late.length === 0) return null
  const names = cycle.late.map((item) =>
    interpolate(text.late.item, { name: item.reviewer.name, count: item.toSign }),
  )
  return (
    <p className="pf-late" role="status">
      <AiMark />
      {interpolate(plural(cycle.late.length, text.late.line), { names: names.join('; ') })}
    </p>
  )
}
