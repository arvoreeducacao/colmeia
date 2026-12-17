import { Flag } from '@phosphor-icons/react'
import { useState } from 'react'
import { Link } from 'react-router'
import { useResource } from '../../api/use-resource.js'
import { formatCalendarDate, interpolate } from '../../i18n/format.js'
import { useSession } from '../../session/session-context.js'
import { PageHeader } from '../../shell/page-header.js'
import { AiMark } from '../../ui/ai.js'
import { Button } from '../../ui/button.js'
import { EmptyState } from '../../ui/empty-state.js'
import { HelpTip } from '../../ui/help-tip.js'
import { ResourceView } from '../../ui/resource-view.js'
import { StatusDot } from '../../ui/status-dot.js'
import { type Goal, type GoalDetail, type GoalsOverview, loadOverview } from './api.js'
import { goalsMessages as t } from './messages.js'
import { NewGoalForm, ProgressBar, TeamApproval, UpdateForm } from './parts.js'
import { dotOf, mineSections, situation } from './view.js'

const asGoal = (detail: GoalDetail): Goal => {
  const { cycle: _cycle, updates: _updates, ...goal } = detail
  return goal
}

function GoalCard({
  goal,
  primary,
  onSaved,
}: {
  goal: Goal
  primary: boolean
  onSaved: (goal: Goal) => void
}) {
  return (
    <li className="gl-card">
      <div className="gl-card-head">
        <Link className="gl-card-title" to={`/goals/${goal.id}`}>
          {goal.title}
        </Link>
        <span className="gl-situation">
          <StatusDot status={dotOf(goal)} />
          {situation(goal)}
        </span>
      </div>
      {goal.measure ? <p className="gl-card-measure e-muted">{goal.measure}</p> : null}
      <ProgressBar value={goal.progress} label={`${t.update.progress}: ${goal.title}`} />
      {goal.note ? (
        <p className="gl-card-note">
          <AiMark />
          {goal.note}
        </p>
      ) : null}
      {goal.linkedPlan && goal.developmentPlanId ? (
        <Link className="gl-text-link" to={`/development/plans/${goal.developmentPlanId}`}>
          {t.goal.openPlan}
        </Link>
      ) : null}
      {goal.canUpdate ? (
        <UpdateForm goal={goal} primary={primary} onSaved={(next) => onSaved(asGoal(next))} />
      ) : null}
    </li>
  )
}

export function MineView({ initial, personId }: { initial: GoalsOverview; personId: string }) {
  const [goals, setGoals] = useState(initial.goals)
  const [adding, setAdding] = useState(false)
  const replace = (next: Goal) =>
    setGoals((current) =>
      current.some((goal) => goal.id === next.id)
        ? current.map((goal) => (goal.id === next.id ? next : goal))
        : [...current, next],
    )
  if (!initial.cycle)
    return <EmptyState icon={Flag} title={t.mine.noCycle.title} text={t.mine.noCycle.text} />
  const { toApprove, toUpdate, team } = mineSections(
    goals,
    personId,
    initial.reports.map((person) => person.id),
  )
  const approvalFirst = toApprove.length > 0
  const canAdd = initial.reports.length > 0
  if (toApprove.length === 0 && toUpdate.length === 0 && team.length === 0 && !canAdd)
    return <EmptyState icon={Flag} title={t.mine.empty.title} text={t.mine.empty.text} />
  return (
    <div className="gl-page">
      <p className="gl-cycle-line e-muted">
        {initial.cycle.name} ·{' '}
        {interpolate(t.cycle.range, {
          start: formatCalendarDate(initial.cycle.startsOn),
          end: formatCalendarDate(initial.cycle.endsOn),
        })}
      </p>
      {toApprove.length > 0 ? (
        <section className="gl-section" aria-labelledby="gl-to-approve">
          <h2 id="gl-to-approve">{t.mine.toApprove}</h2>
          {toApprove.map((group, index) => (
            <TeamApproval
              key={group.id}
              group={group}
              primary={index === 0}
              onApproved={(done) => {
                for (const goal of done) replace(asGoal(goal))
              }}
            />
          ))}
        </section>
      ) : null}
      {toUpdate.length > 0 ? (
        <section className="gl-section" aria-labelledby="gl-to-update">
          <h2 id="gl-to-update">{t.mine.toUpdate}</h2>
          <ul className="gl-cards">
            {toUpdate.map((goal, index) => (
              <GoalCard key={goal.id} goal={goal} primary={!approvalFirst && index === 0} onSaved={replace} />
            ))}
          </ul>
        </section>
      ) : null}
      {team.length > 0 || canAdd ? (
        <section className="gl-section" aria-labelledby="gl-team">
          <div className="gl-section-head">
            <h2 id="gl-team">{t.mine.team}</h2>
            {canAdd && !adding ? (
              <Button size="sm" onClick={() => setAdding(true)}>
                {t.newGoal.open}
              </Button>
            ) : null}
          </div>
          {adding ? (
            <NewGoalForm
              reports={initial.reports}
              onCancel={() => setAdding(false)}
              onCreated={(goal) => {
                replace(asGoal(goal))
                setAdding(false)
              }}
            />
          ) : null}
          {team.length > 0 ? (
            <ul className="gl-cards">
              {team.map((goal) => (
                <GoalCard key={goal.id} goal={goal} primary={false} onSaved={replace} />
              ))}
            </ul>
          ) : null}
        </section>
      ) : null}
    </div>
  )
}

export function MyGoalsPage() {
  const session = useSession()
  const resource = useResource(loadOverview)
  return (
    <>
      <PageHeader
        title={t.mine.title}
        meta={<HelpTip label={t.mine.title} text={t.mine.help} side="below" />}
      />
      <div className="e-body">
        <ResourceView resource={resource} loading={t.loading} shape="detail" error={t.failure}>
          {(overview) => <MineView initial={overview} personId={session.person.id} />}
        </ResourceView>
      </div>
    </>
  )
}
