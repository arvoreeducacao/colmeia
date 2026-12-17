import { Flag } from '@phosphor-icons/react'
import { useState } from 'react'
import { Link } from 'react-router'
import { useResource } from '../../api/use-resource.js'
import { formatCalendarDate, interpolate, plural } from '../../i18n/format.js'
import { PageHeader } from '../../shell/page-header.js'
import { AiMark } from '../../ui/ai.js'
import { Button } from '../../ui/button.js'
import { ConfirmPopover } from '../../ui/confirm-popover.js'
import { DatePicker } from '../../ui/date-picker.js'
import { EmptyState } from '../../ui/empty-state.js'
import { HelpTip } from '../../ui/help-tip.js'
import { Input } from '../../ui/input.js'
import { ResourceView } from '../../ui/resource-view.js'
import { StatusDot } from '../../ui/status-dot.js'
import {
  type CycleProposal,
  closeCycle,
  type Goal,
  type GoalCycle,
  type GoalsOverview,
  loadOverview,
  openCycle,
} from './api.js'
import { goalsMessages as t } from './messages.js'
import { AlertList, Labeled, ProgressBar } from './parts.js'
import { dotOf, percent, situation, teamGroups } from './view.js'

export function ProposalCard({
  proposal,
  onOpened,
}: {
  proposal: CycleProposal
  onOpened: (overview: GoalsOverview) => void
}) {
  const [adjusting, setAdjusting] = useState(false)
  const [name, setName] = useState(proposal.name)
  const [startsOn, setStartsOn] = useState<string | null>(proposal.startsOn)
  const [endsOn, setEndsOn] = useState<string | null>(proposal.endsOn)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const ready = name.trim() !== '' && startsOn !== null && endsOn !== null && endsOn > startsOn
  const open = async () => {
    if (!startsOn || !endsOn) return
    setBusy(true)
    setFailed(false)
    try {
      onOpened(await openCycle({ name: name.trim(), startsOn, endsOn }))
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="gl-proposal" aria-label={interpolate(t.proposal.title, { name })}>
      <div className="gl-proposal-head">
        <AiMark />
        <h2>{interpolate(t.proposal.title, { name })}</h2>
      </div>
      <p className="gl-proposal-text">
        {interpolate(t.proposal.text, {
          start: formatCalendarDate(startsOn ?? proposal.startsOn, 'long'),
          end: formatCalendarDate(endsOn ?? proposal.endsOn, 'long'),
          teams: plural(proposal.teams, t.proposal.teams),
        })}
      </p>
      <div className="gl-proposal-split">
        <div>
          <h3>{t.proposal.auto}</h3>
          <ul>
            {t.proposal.autoItems.map((item) => (
              <li key={item}>{interpolate(item, { days: proposal.updateEveryDays })}</li>
            ))}
          </ul>
        </div>
        <div>
          <h3>{t.proposal.approval}</h3>
          <ul>
            {t.proposal.approvalItems.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
      </div>
      {adjusting ? (
        <div className="gl-proposal-fields">
          <Labeled label={t.proposal.name}>
            {(id) => (
              <Input
                id={id}
                size="sm"
                value={name}
                maxLength={80}
                onChange={(event) => setName(event.target.value)}
              />
            )}
          </Labeled>
          <DatePicker label={t.proposal.starts} size="sm" value={startsOn} onChange={setStartsOn} />
          <DatePicker
            label={t.proposal.ends}
            size="sm"
            value={endsOn}
            min={startsOn ?? undefined}
            onChange={setEndsOn}
          />
        </div>
      ) : null}
      {failed ? (
        <p className="e-field-error" role="alert">
          {t.proposal.failure}
        </p>
      ) : null}
      <div className="gl-proposal-actions">
        <Button variant="primary" size="sm" disabled={busy || !ready} onClick={open}>
          {busy ? t.proposal.opening : t.proposal.open}
        </Button>
        {adjusting ? null : (
          <Button variant="quiet" size="sm" onClick={() => setAdjusting(true)}>
            {t.proposal.adjust}
          </Button>
        )}
      </div>
    </section>
  )
}

function CycleBar({ cycle, onClosed }: { cycle: GoalCycle; onClosed: (overview: GoalsOverview) => void }) {
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  return (
    <div className="gl-cycle">
      <div className="gl-cycle-text">
        <h2>{cycle.name}</h2>
        <p className="e-muted">
          {interpolate(t.cycle.range, {
            start: formatCalendarDate(cycle.startsOn),
            end: formatCalendarDate(cycle.endsOn),
          })}
          {' · '}
          {interpolate(t.cycle.elapsed, { percent: percent(cycle.elapsed * 100) })}
        </p>
      </div>
      <ConfirmPopover
        open={confirming}
        onOpenChange={setConfirming}
        trigger={
          <Button variant="quiet" size="sm">
            {t.cycle.close}
          </Button>
        }
        title={t.cycle.close}
        text={interpolate(t.cycle.closeConfirm, { name: cycle.name })}
        confirmLabel={t.cycle.closeYes}
        cancelLabel={t.cycle.closeNo}
        busy={busy}
        error={error}
        onConfirm={async () => {
          setBusy(true)
          setError(null)
          try {
            onClosed(await closeCycle(cycle.id))
            setConfirming(false)
          } catch {
            setError(t.goal.failure.generic)
          } finally {
            setBusy(false)
          }
        }}
      />
    </div>
  )
}

function GoalRow({ goal, showTeam }: { goal: Goal; showTeam: boolean }) {
  return (
    <tr>
      <td>
        <Link className="gl-row-link" to={`/goals/${goal.id}`}>
          <b>{goal.title}</b>
          <span className="e-muted">
            {showTeam ? (goal.team?.name ?? goal.person?.name ?? '') : (goal.owner?.name ?? '')}
          </span>
        </Link>
      </td>
      <td className="gl-cell-progress">
        <ProgressBar value={goal.progress} label={`${t.table.progress}: ${goal.title}`} />
      </td>
      <td>
        <span className="gl-situation">
          <StatusDot status={dotOf(goal)} />
          {situation(goal)}
        </span>
      </td>
      <td className="gl-cell-date e-num">
        {goal.nextUpdateOn ? formatCalendarDate(goal.nextUpdateOn) : t.table.noDate}
      </td>
    </tr>
  )
}

function GoalTable({
  caption,
  goals,
  showTeam,
}: {
  caption: string
  goals: readonly Goal[]
  showTeam: boolean
}) {
  return (
    <table className="gl-table">
      <caption>{caption}</caption>
      <thead>
        <tr>
          <th scope="col">{t.table.goal}</th>
          <th scope="col" className="gl-cell-progress">
            <span className="gl-th-help">
              {t.table.progress}
              <HelpTip label={t.table.progress} text={t.table.progressHelp} />
            </span>
          </th>
          <th scope="col" className="gl-cell-status">
            {t.table.status}
          </th>
          <th scope="col" className="gl-cell-date">
            {t.table.next}
          </th>
        </tr>
      </thead>
      <tbody>
        {goals.map((goal) => (
          <GoalRow key={goal.id} goal={goal} showTeam={showTeam} />
        ))}
      </tbody>
    </table>
  )
}

export function CycleGoals({ goals }: { goals: readonly Goal[] }) {
  const groups = teamGroups(goals.filter((goal) => goal.status !== 'drafting'))
  const people = goals.filter((goal) => goal.kind === 'person')
  const drafting = new Set(goals.filter((goal) => goal.status === 'drafting').map((goal) => goal.team?.name))
  if (groups.length === 0 && people.length === 0 && drafting.size === 0)
    return <p className="e-muted">{t.table.empty}</p>
  return (
    <div className="gl-teams">
      {groups.map((group) => (
        <GoalTable
          key={group.id}
          caption={`${group.name} · ${group.goals[0]?.owner?.name ?? ''}`}
          goals={group.goals}
          showTeam={false}
        />
      ))}
      {drafting.size > 0 ? (
        <p className="gl-drafting-line">
          <AiMark state="working" />
          {interpolate(t.goal.drafting, {
            team: new Intl.ListFormat('pt-BR', { type: 'conjunction' }).format(
              [...drafting].filter((name): name is string => Boolean(name)),
            ),
          })}
        </p>
      ) : null}
      {people.length > 0 ? <GoalTable caption={t.table.person} goals={people} showTeam /> : null}
    </div>
  )
}

export function GoalsView({ initial }: { initial: GoalsOverview }) {
  const [overview, setOverview] = useState(initial)
  const [version, setVersion] = useState(0)
  const replace = (next: GoalsOverview) => {
    setOverview(next)
    setVersion(version + 1)
  }
  if (!overview.cycle) {
    if (overview.proposal) return <ProposalCard proposal={overview.proposal} onOpened={replace} />
    return <EmptyState icon={Flag} title={t.mine.noCycle.title} text={t.mine.noCycle.text} />
  }
  return (
    <div className="gl-page">
      <CycleBar cycle={overview.cycle} onClosed={replace} />
      {overview.canManage ? (
        <section className="gl-alert-box" aria-label={t.alerts.title}>
          <h2 className="gl-alert-title">
            <AiMark />
            {t.alerts.title}
          </h2>
          <AlertList key={version} alerts={overview.alerts} />
        </section>
      ) : null}
      <CycleGoals goals={overview.goals} />
    </div>
  )
}

export function GoalsPage() {
  const resource = useResource(loadOverview)
  return (
    <>
      <PageHeader title={t.title} meta={<HelpTip label={t.title} text={t.help} side="below" />} />
      <div className="e-body">
        <ResourceView resource={resource} loading={t.loading} shape="list" error={t.failure}>
          {(overview) => <GoalsView initial={overview} />}
        </ResourceView>
      </div>
    </>
  )
}
