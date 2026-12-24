import { CaretRight, Check, Users } from '@phosphor-icons/react'
import { useCallback, useMemo, useState } from 'react'
import { Link } from 'react-router'
import type { MyTeam, TeamMember, TeamSection } from '../../../../src/profile/team.js'
import { useResource } from '../../api/use-resource.js'
import { formatCalendarDate, interpolate, plural } from '../../i18n/format.js'
import { useSession } from '../../session/session-context.js'
import { messages as shellMessages } from '../../shell/messages.js'
import { useOpensInPeopleOps } from '../../shell/nav-context.js'
import { PageHeader } from '../../shell/page-header.js'
import { Avatar } from '../../ui/avatar.js'
import { Button, ButtonLink } from '../../ui/button.js'
import { EmptyState } from '../../ui/empty-state.js'
import { HelpTip } from '../../ui/help-tip.js'
import { ModelHead } from '../../ui/model-head.js'
import { ResourceView } from '../../ui/resource-view.js'
import { type Status, StatusDot } from '../../ui/status-dot.js'
import { localToday, tenure } from './format.js'
import { loadMyTeam } from './load.js'
import { messages } from './messages.js'
import { hasActions, loadTeamActions, type MemberActions, type TeamActions } from './team-actions.js'
import { MAX_OFFBOARDINGS, OffboardingBar, type Outcome, outcomeLines } from './team-offboarding.js'

const text = messages.myTeam
const status = messages.person.status

export function memberDetails(member: TeamMember, today: string): string[] {
  const parts: string[] = []
  if (member.group === 'arriving') {
    parts.push(
      member.startDate
        ? interpolate(status.arriving, { date: formatCalendarDate(member.startDate) })
        : status.arrivingSoon,
    )
  } else if (member.group === 'on_leave') parts.push(status.on_leave)
  else if (member.status === 'onboarding') parts.push(status.onboarding)
  else if (member.startDate) parts.push(interpolate(text.tenure, { tenure: tenure(member.startDate, today) }))
  const leads = plural(member.reportsCount, text.leads)
  if (leads) parts.push(leads)
  return parts
}

export type Picking = { chosen: readonly string[]; toggle: (personId: string) => void }

export function togglePick(chosen: readonly string[], personId: string): string[] {
  if (chosen.includes(personId)) return chosen.filter((id) => id !== personId)
  return chosen.length >= MAX_OFFBOARDINGS ? [...chosen] : [...chosen, personId]
}

export type ActionLine = { key: string; status: Status; text: string; to: string; person?: true }

export function memberActionLines(member: TeamMember, actions: MemberActions | undefined): ActionLine[] {
  if (!hasActions(actions)) return []
  const lines: ActionLine[] = []
  if (actions.timeOff > 0) {
    lines.push({
      key: 'time-off',
      status: 'warn',
      text: plural(actions.timeOff, text.actions.timeOff),
      to: '/me/team/time-off',
    })
  }
  if (actions.review) {
    lines.push({
      key: 'review',
      status: 'warn',
      text: text.actions.review,
      to: `/me/team/reviews/${encodeURIComponent(actions.review.cycleId)}?review=${encodeURIComponent(actions.review.reviewId)}`,
    })
  }
  if (actions.probation) {
    const { state, date } = actions.probation
    lines.push({
      key: 'probation',
      status: state === 'overdue' ? 'risk' : state === 'waiting' ? 'warn' : 'idle',
      text: interpolate(text.actions.probation[state], { date: formatCalendarDate(date) }),
      to: `/people/${member.id}`,
      person: true,
    })
  }
  return lines
}

function MemberCard({
  member,
  today,
  actions,
  picking,
}: {
  member: TeamMember
  today: string
  actions?: MemberActions
  picking?: Picking
}) {
  const lines = memberActionLines(member, actions)
  const away = useOpensInPeopleOps(`/people/${member.id}`)
  const pickable = picking !== undefined && member.group !== 'arriving'
  const picked = pickable && picking.chosen.includes(member.id)
  const body = (
    <>
      <Avatar name={member.name} personId={member.id} />
      <span className="mt-card-text">
        <b className="mt-card-name">{member.name}</b>
        {member.positionTitle ? <small>{member.positionTitle}</small> : null}
        {memberDetails(member, today).map((detail) => (
          <small key={detail} className="mt-card-meta">
            {detail}
          </small>
        ))}
        {away && !picking ? <small className="mt-away">{shellMessages.seeInPeopleOps}</small> : null}
      </span>
    </>
  )
  const lineContent = (line: ActionLine) => (
    <>
      <StatusDot status={line.status} />
      <span className="mt-action-text">
        {line.text}
        {away && line.person ? <small className="mt-away">{shellMessages.seeInPeopleOps}</small> : null}
      </span>
    </>
  )
  if (picking) {
    const content = (
      <>
        <span className="mt-card-main">
          <span className={picked ? 'e-check is-on mt-card-pick' : 'e-check mt-card-pick'} aria-hidden="true">
            {pickable ? <span className="e-check-box">{picked ? <Check weight="bold" /> : null}</span> : null}
          </span>
          {body}
        </span>
        {lines.length > 0 ? (
          <span className="mt-actions">
            {lines.map((line) => (
              <span key={line.key} className="mt-action">
                {lineContent(line)}
              </span>
            ))}
          </span>
        ) : null}
      </>
    )
    if (!pickable) return <div className="mt-card is-picking is-locked">{content}</div>
    return (
      // biome-ignore lint/a11y/useSemanticElements: web/AGENTS.md forbids the native checkbox; the whole card follows the WAI-ARIA checkbox pattern
      <button
        type="button"
        role="checkbox"
        aria-checked={picked}
        aria-label={interpolate(text.offboard.select, { name: member.name })}
        className={picked ? 'mt-card is-picking is-pickable is-picked' : 'mt-card is-picking is-pickable'}
        onClick={() => picking.toggle(member.id)}
      >
        {content}
      </button>
    )
  }
  return (
    <div className="mt-card">
      <Link className="mt-card-main" to={`/people/${member.id}`}>
        {body}
      </Link>
      {lines.length > 0 ? (
        <ul className="mt-actions" aria-label={text.actions.label}>
          {lines.map((line) => (
            <li key={line.key}>
              <Link className="mt-action" to={line.to}>
                {lineContent(line)}
                <CaretRight className="mt-action-caret" weight="bold" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}

function Section({
  section,
  today,
  actions,
  picking,
}: {
  section: TeamSection
  today: string
  actions?: TeamActions
  picking?: Picking
}) {
  const headingId = `mt-${section.leader.id}`
  return (
    <section className="mt-section" aria-labelledby={headingId}>
      <h2 className="pp-h" id={headingId}>
        {section.direct ? text.direct : interpolate(text.under, { name: section.leader.name })}
        <span className="pp-h-meta e-num">{plural(section.people.length, text.size)}</span>
      </h2>
      <ul className="mt-grid">
        {section.people.map((member) => (
          <li key={member.id}>
            <MemberCard member={member} today={today} actions={actions?.[member.id]} picking={picking} />
          </li>
        ))}
      </ul>
    </section>
  )
}

export function MyTeamContent({
  team,
  today,
  actions,
  picking,
}: {
  team: MyTeam
  today: string
  actions?: TeamActions
  picking?: Picking
}) {
  if (team.sections.length === 0) {
    return (
      <EmptyState
        icon={Users}
        title={text.empty.title}
        text={text.empty.text}
        action={<ButtonLink to="/me/data">{text.empty.action}</ButtonLink>}
      />
    )
  }
  return (
    <div className="mt-body">
      {team.sections.map((section) => (
        <Section
          key={section.leader.id}
          section={section}
          today={today}
          actions={actions}
          picking={picking}
        />
      ))}
    </div>
  )
}

export function MyTeamPage() {
  const session = useSession()
  const load = useCallback((signal: AbortSignal) => loadMyTeam(session, signal), [session])
  const team = useResource(load)
  const actions = useResource(loadTeamActions)
  const [chosen, setChosen] = useState<string[] | null>(null)
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const names = useMemo(() => {
    const byId: Record<string, string> = {}
    if (team.status === 'ready') {
      for (const section of team.data.sections)
        for (const member of section.people) byId[member.id] = member.name
    }
    return byId
  }, [team])
  const picking: Picking | undefined = chosen
    ? { chosen, toggle: (personId) => setChosen((current) => togglePick(current ?? [], personId)) }
    : undefined
  const canPick = team.status === 'ready' && team.data.size > 0
  const meta =
    team.status === 'ready' && team.data.size > 0 ? (
      <>
        <span className="e-num">{plural(team.data.size, text.size)}</span>
        <HelpTip label={text.sizeHelp.label} text={text.sizeHelp.text} />
      </>
    ) : undefined
  return (
    <>
      <PageHeader
        title={text.title}
        actions={
          canPick && !chosen ? (
            <Button
              size="sm"
              onClick={() => {
                setOutcome(null)
                setChosen([])
              }}
            >
              {text.offboard.start}
            </Button>
          ) : undefined
        }
      />
      <div className="e-body">
        <ModelHead
          eyebrow={shellMessages.nav.groups.my_team}
          title={text.title}
          summary={meta}
          pending={team.status === 'loading'}
        />
        {outcome
          ? outcomeLines(outcome).map((line) => (
              <p key={line} className="mt-offboard-sent e-fresh" role="status">
                {line}
              </p>
            ))
          : null}
        <ResourceView resource={team} loading={text.loading} shape="rows" avatar rows={3} error={text.error}>
          {(data) => (
            <MyTeamContent
              team={data}
              today={localToday()}
              actions={actions.status === 'ready' ? actions.data : undefined}
              picking={picking}
            />
          )}
        </ResourceView>
      </div>
      {chosen ? (
        <OffboardingBar
          chosen={chosen}
          names={names}
          onCancel={() => setChosen(null)}
          onDone={(result) => {
            setChosen(null)
            setOutcome(result)
          }}
        />
      ) : null}
    </>
  )
}
