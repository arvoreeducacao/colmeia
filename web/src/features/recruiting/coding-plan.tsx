import { LockKey } from '@phosphor-icons/react'
import { useCallback, useId, useState } from 'react'
import { ApiError } from '../../api/fetch-json.js'
import { interpolate } from '../../i18n/format.js'
import { Button } from '../../ui/button.js'
import type { RecruitingClient } from './api/client.js'
import {
  type Challenge,
  type CodingAttempt,
  type CodingPlan,
  type CodingTrial,
  planBudget,
} from './api/schemas.js'
import { formatDollars } from './coding.js'
import { CodingNoticeButton } from './coding-notice.js'
import {
  modelLabel,
  PlanFields,
  PlanSummary,
  planRows,
  repeatable,
  samePlan,
  titleOf,
  usePlanDraft,
} from './coding-plan-form.js'
import { messages } from './messages.js'
import { formatSchedule } from './plan-schedule.js'
import { useLoader } from './use-loader.js'

const text = messages.coding.plan

export type PlanClient = Pick<
  RecruitingClient,
  | 'getPrepKit'
  | 'listChallenges'
  | 'setCodingPlan'
  | 'listRecentPlans'
  | 'previewCodingNotice'
  | 'sendCodingNotice'
>

export type ChallengeGroup = { position: number; title: string | null; attempts: CodingAttempt[] }

export function challengeGroups(attempts: readonly CodingAttempt[]): ChallengeGroup[] {
  const groups = new Map<number, ChallengeGroup>()
  for (const attempt of attempts) {
    const group = groups.get(attempt.position) ?? { position: attempt.position, title: null, attempts: [] }
    group.attempts.push(attempt)
    group.title = group.title ?? attempt.challengeTitle
    groups.set(attempt.position, group)
  }
  return [...groups.values()].sort((a, b) => a.position - b.position)
}

export function plannedTotal(attempts: readonly CodingAttempt[], plan: CodingPlan | null): number {
  const reached = attempts.reduce((top, attempt) => Math.max(top, attempt.position + 1), 0)
  return Math.max(plan?.challengeIds.length ?? 1, reached, 1)
}

export function trialScore(
  attempts: readonly CodingAttempt[],
  total: number,
): { score: number; done: number } | null {
  const latest = new Map<number, number>()
  for (const attempt of attempts) {
    if (attempt.status !== 'done' || attempt.score === null) continue
    latest.set(attempt.position, attempt.score)
  }
  if (latest.size === 0) return null
  const sum = [...latest.values()].reduce((all, value) => all + value, 0)
  return { score: Math.round((sum / total) * 10) / 10, done: latest.size }
}

export function planLocked(trial: Pick<CodingTrial, 'status' | 'started'>): boolean {
  return trial.status !== 'invited' || trial.started
}

type SaveState = 'idle' | 'saving' | 'saved' | 'failed' | 'started' | 'unpublished'

function LockedPlan({
  plan,
  challenges,
  expired,
}: {
  plan: CodingPlan | null
  challenges: readonly Challenge[]
  expired: boolean
}) {
  if (!plan) return <p className="rc-plan-note">{expired ? text.expired : text.lockedDefault}</p>
  return (
    <>
      <p className="rc-plan-note">
        <LockKey aria-hidden="true" />
        {expired ? text.expired : text.locked}
      </p>
      <ol className="rc-plan-list" aria-label={text.listLabel}>
        {plan.challengeIds.map((id, index) => (
          <li key={id} className="rc-plan-row">
            <span className="rc-plan-place e-num">{interpolate(text.place, { number: index + 1 })}</span>
            <span className="rc-plan-name">
              <span className="rc-plan-title">{titleOf(id, challenges)}</span>
            </span>
          </li>
        ))}
      </ol>
      <p className="rc-plan-total e-num">{interpolate(text.totalLocked, { minutes: plan.minutes })}</p>
      <p className="rc-plan-hint">{interpolate(text.localeLocked, { locale: text.locales[plan.locale] })}</p>
      <p className="rc-plan-hint">
        {interpolate(text.termsLocked, {
          format: text.formats[plan.format],
          model: modelLabel(plan.model),
          budget: plan.budgetUsd ? formatDollars(plan.budgetUsd) : text.budgetOfChallenges,
        })}
      </p>
      {plan.scheduledAt ? (
        <p className="rc-plan-hint">
          {interpolate(text.scheduleLocked, { when: formatSchedule(plan.scheduledAt) })}
        </p>
      ) : null}
    </>
  )
}

export function CodingPlanSection({
  applicationId,
  trial,
  client,
  onSaved,
}: {
  applicationId: string
  trial: CodingTrial
  client: PlanClient
  onSaved?: (plan: CodingPlan) => void
}) {
  const titleId = useId()
  const fetchChallenges = useCallback(
    () =>
      Promise.all([
        client.listChallenges('active'),
        client.listRecentPlans().catch(() => []),
        client.getPrepKit(),
      ]),
    [client],
  )
  const { state, reload } = useLoader(fetchChallenges)
  const [saved, setSaved] = useState<CodingPlan | null>(trial.plan)
  const [save, setSave] = useState<SaveState>('idle')
  const [startedMeanwhile, setStartedMeanwhile] = useState(false)
  const [challenges, plans] = state.status === 'ready' ? state.data : [[], []]
  const cap = state.status === 'ready' ? state.data[2].kit.personAiUsd : planBudget.max
  const draft = usePlanDraft(trial.plan, saved, challenges, cap, () => setSave('idle'))
  const setups = repeatable(plans, challenges, trial.id)
  const locked = planLocked(trial) || startedMeanwhile

  const { plan } = draft
  const { ids, when } = draft.values
  const unchanged = saved !== null && plan !== null && samePlan(saved, plan)
  const dirty = saved ? !unchanged : ids.length > 0 || Boolean(when.date || when.time)
  const canSave = !locked && plan !== null && !unchanged && save !== 'saving'

  const submit = () => {
    if (!canSave || !plan) return
    setSave('saving')
    client.setCodingPlan(trial.id, plan).then(
      (next) => {
        setSaved(next)
        setSave('saved')
        onSaved?.(next)
      },
      (error: unknown) => {
        if (error instanceof ApiError && error.status === 409) {
          setStartedMeanwhile(true)
          setSave('started')
          return
        }
        setSave(error instanceof ApiError && error.status === 422 ? 'unpublished' : 'failed')
      },
    )
  }

  return (
    <section className="rc-plan" aria-labelledby={titleId}>
      <header className="rc-plan-head">
        <h2 id={titleId} className="rc-plan-heading">
          {text.title}
        </h2>
        <p className="rc-plan-intro">{text.intro}</p>
      </header>
      {state.status === 'loading' ? (
        <div className="rc-plan-bone" role="status" aria-busy="true">
          <i className="sk-bone" />
          <i className="sk-bone" />
          <span className="e-visually-hidden">{text.loading}</span>
        </div>
      ) : state.status === 'error' ? (
        <p className="rc-plan-note" role="alert">
          {text.loadFailed}
          <Button size="sm" onClick={reload}>
            {text.retry}
          </Button>
        </p>
      ) : locked ? (
        <>
          {save === 'started' ? (
            <p className="rc-error" role="alert">
              {text.started}
            </p>
          ) : null}
          <LockedPlan
            plan={saved}
            challenges={challenges}
            expired={trial.status === 'expired' && !trial.started && !startedMeanwhile}
          />
        </>
      ) : (
        <form
          className="rc-plan-form"
          onSubmit={(event) => {
            event.preventDefault()
            submit()
          }}
        >
          <PlanFields draft={draft} challenges={challenges} setups={setups} disabled={save === 'saving'} />
          {plan ? <PlanSummary rows={planRows(plan, challenges)} /> : null}
          <div className="rc-plan-foot">
            <Button type="submit" variant="primary" disabled={!canSave}>
              {save === 'saving' ? text.saving : text.save}
            </Button>
            <CodingNoticeButton
              applicationId={applicationId}
              client={client}
              label={text.notify}
              disabled={dirty || save === 'saving'}
            />
            {dirty && ids.length > 0 ? <span className="rc-plan-status">{text.notifySave}</span> : null}
            <span className="rc-plan-status" role="status">
              {save === 'saved' ? text.saved : null}
            </span>
            {ids.length === 0 ? (
              <span className="rc-plan-status">{saved ? text.emptySaved : text.empty}</span>
            ) : null}
          </div>
          {save === 'failed' || save === 'unpublished' ? (
            <p className="rc-error" role="alert">
              {save === 'failed' ? text.failed : text.unpublished}
            </p>
          ) : null}
        </form>
      )}
    </section>
  )
}
