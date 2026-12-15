import { Users } from '@phosphor-icons/react'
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
import { localToday, tenure } from './format.js'
import { loadMyTeam } from './load.js'
import { messages } from './messages.js'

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

function MemberCard({ member, today }: { member: TeamMember; today: string }) {
  return (
    <Link className="mt-card" to={`/people/${member.id}`}>
      <Avatar name={member.name} />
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
  )
}

function Section({ section, today }: { section: TeamSection; today: string }) {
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
            <MemberCard member={member} today={today} />
          </li>
        ))}
      </ul>
    </section>
  )
}

export function MyTeamContent({ team, viewerId, today }: { team: MyTeam; viewerId: string; today: string }) {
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
        <Section key={section.leader.id} section={section} today={today} />
      ))}
    </div>
  )
}

export function MyTeamPage() {
  const session = useSession()
  const load = useCallback((signal: AbortSignal) => loadMyTeam(session, signal), [session])
  const team = useResource(load)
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
          {(data) => <MyTeamContent team={data} viewerId={session.person.id} today={localToday()} />}
        </ResourceView>
      </div>
    </>
  )
}
