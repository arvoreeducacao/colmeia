import { CaretRight, Users } from '@phosphor-icons/react'
import { useCallback } from 'react'
import { Link } from 'react-router'
import type { MyTeam, TeamMember, TeamSection } from '../../../../src/profile/team.js'
import { useResource } from '../../api/use-resource.js'
import { formatCalendarDate, interpolate, plural } from '../../i18n/format.js'
import { useSession } from '../../session/session-context.js'
import { PageHeader } from '../../shell/page-header.js'
import { Avatar } from '../../ui/avatar.js'
import { ButtonLink } from '../../ui/button.js'
import { EmptyState } from '../../ui/empty-state.js'
import { HelpTip } from '../../ui/help-tip.js'
import { ResourceView } from '../../ui/resource-view.js'
import { type Status, StatusDot } from '../../ui/status-dot.js'
import { localToday, tenure } from './format.js'
import { loadMyTeam } from './load.js'
import { messages } from './messages.js'
import { hasActions, loadTeamActions, type MemberActions, type TeamActions } from './team-actions.js'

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

export type ActionLine = { key: string; status: Status; text: string; to: string }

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
    })
  }
  return lines
}

function MemberCard({
  member,
  today,
  actions,
}: {
  member: TeamMember
  today: string
  actions?: MemberActions
}) {
  const lines = memberActionLines(member, actions)
  return (
    <div className="mt-card">
      <Link className="mt-card-main" to={`/people/${member.id}`}>
        <Avatar name={member.name} personId={member.id} />
        <span className="mt-card-text">
          <b className="mt-card-name">{member.name}</b>
          {member.positionTitle ? <small>{member.positionTitle}</small> : null}
          {memberDetails(member, today).map((detail) => (
            <small key={detail} className="mt-card-meta">
              {detail}
            </small>
          ))}
        </span>
      </Link>
      {lines.length > 0 ? (
        <ul className="mt-actions" aria-label={text.actions.label}>
          {lines.map((line) => (
            <li key={line.key}>
              <Link className="mt-action" to={line.to}>
                <StatusDot status={line.status} />
                <span className="mt-action-text">{line.text}</span>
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
}: {
  section: TeamSection
  today: string
  actions?: TeamActions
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
            <MemberCard member={member} today={today} actions={actions?.[member.id]} />
          </li>
        ))}
      </ul>
    </section>
  )
}

export function MyTeamContent({
  team,
  viewerId,
  today,
  actions,
}: {
  team: MyTeam
  viewerId: string
  today: string
  actions?: TeamActions
}) {
  if (team.sections.length === 0) {
    return (
      <EmptyState
        icon={Users}
        title={text.empty.title}
        text={text.empty.text}
        action={<ButtonLink to={`/people/${viewerId}`}>{text.empty.action}</ButtonLink>}
      />
    )
  }
  return (
    <div className="mt-body">
      {team.sections.map((section) => (
        <Section key={section.leader.id} section={section} today={today} actions={actions} />
      ))}
    </div>
  )
}

export function MyTeamPage() {
  const session = useSession()
  const load = useCallback((signal: AbortSignal) => loadMyTeam(session, signal), [session])
  const team = useResource(load)
  const actions = useResource(loadTeamActions)
  const meta =
    team.status === 'ready' && team.data.size > 0 ? (
      <>
        <span className="e-num">{plural(team.data.size, text.size)}</span>
        <HelpTip label={text.sizeHelp.label} text={text.sizeHelp.text} />
      </>
    ) : undefined
  return (
    <>
      <PageHeader title={text.title} meta={meta} />
      <div className="e-body">
        <ResourceView resource={team} loading={text.loading} shape="cards" error={text.error}>
          {(data) => (
            <MyTeamContent
              team={data}
              viewerId={session.person.id}
              today={localToday()}
              actions={actions.status === 'ready' ? actions.data : undefined}
            />
          )}
        </ResourceView>
      </div>
    </>
  )
}
