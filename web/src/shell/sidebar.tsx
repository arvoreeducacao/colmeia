import { SignOut } from '@phosphor-icons/react'
import { Link } from 'react-router'
import { displayName, type Session } from '../session/session.js'
import { Avatar } from '../ui/avatar.js'
import { BrandMark } from './brand-mark.js'
import { messages } from './messages.js'
import { availableModes, type Nav, type NavItem, type NavMode } from './nav.js'

function NavBadge({ useBadge, strong }: { useBadge: () => number | undefined; strong?: boolean }) {
  const count = useBadge()
  if (count === undefined || count === 0) return null
  return <span className={strong ? 'c e-num is-strong' : 'c e-num'}>{count.toLocaleString('pt-BR')}</span>
}

function NavLink({ item, active }: { item: NavItem; active: boolean }) {
  const Icon = item.icon
  return (
    <Link to={item.to} className={active ? 'on' : undefined} aria-current={active ? 'page' : undefined}>
      <Icon aria-hidden="true" />
      <span>{item.label}</span>
      {item.useBadge ? <NavBadge useBadge={item.useBadge} strong={item.strongBadge} /> : null}
    </Link>
  )
}

function NavEntryItem({ item, active }: { item: NavItem; active: boolean }) {
  if (item.useVisible) return <GatedNavEntry item={item} useVisible={item.useVisible} active={active} />
  return (
    <li>
      <NavLink item={item} active={active} />
    </li>
  )
}

function GatedNavEntry({
  item,
  useVisible,
  active,
}: {
  item: NavItem
  useVisible: () => boolean
  active: boolean
}) {
  if (!useVisible()) return null
  return (
    <li>
      <NavLink item={item} active={active} />
    </li>
  )
}

export function opsTeamOf(session: Pick<Session, 'roles'>): 'people_team' | 'payroll' {
  return session.roles.includes('payroll') && !session.roles.includes('people_team')
    ? 'payroll'
    : 'people_team'
}

export function Sidebar({
  id,
  nav,
  mode,
  active,
  session,
  onModeChange,
  onSignOut,
}: {
  id: string
  nav: Nav
  mode: NavMode
  active: NavItem | undefined
  session: Session
  onModeChange: (mode: NavMode) => void
  onSignOut: () => void
}) {
  const modes = availableModes(session)
  const groups = nav[mode]
  return (
    <div className="sb" id={id}>
      <div className="sb-ws">
        <BrandMark />
        {messages.brand}
      </div>
      {modes.length > 1 ? (
        <fieldset className="sb-mode">
          <legend className="e-visually-hidden">{messages.modes.label}</legend>
          {modes.map((option) => (
            <button
              key={option}
              type="button"
              aria-pressed={option === mode}
              className={option === mode ? 'on' : undefined}
              onClick={() => onModeChange(option)}
            >
              {messages.modes[option]}
            </button>
          ))}
        </fieldset>
      ) : null}
      <nav className="sb-nav" aria-label={messages.mainNav}>
        {groups.map((group) => (
          <div key={group.id} className={group.id === 'footer' ? 'sb-section sb-section-foot' : 'sb-section'}>
            {group.label ? (
              <h2 className="sb-grp" id={`nav-group-${group.id}`}>
                {group.label}
              </h2>
            ) : null}
            <ul aria-labelledby={group.label ? `nav-group-${group.id}` : undefined}>
              {group.items.map((item) => (
                <NavEntryItem key={item.slot} item={item} active={item.slot === active?.slot} />
              ))}
            </ul>
          </div>
        ))}
      </nav>
      <div className="sb-me">
        <Avatar name={session.person.name} personId={session.person.id} size="sm" />
        <span className="sb-me-name">
          {mode === 'people_ops'
            ? `${displayName(session)} · ${messages.peopleOpsSuffix[opsTeamOf(session)]}`
            : session.person.name}
        </span>
        <button
          type="button"
          className="sb-sign-out"
          aria-label={messages.signOut}
          title={messages.signOut}
          onClick={onSignOut}
        >
          <SignOut aria-hidden="true" />
        </button>
      </div>
    </div>
  )
}
