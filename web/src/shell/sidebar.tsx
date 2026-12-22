import { CaretUpDown, SignOut } from '@phosphor-icons/react'
import { Link } from 'react-router'
import { displayName, type Session } from '../session/session.js'
import { Avatar } from '../ui/avatar.js'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu.js'
import { StatusDot } from '../ui/status-dot.js'
import { BrandMark } from './brand-mark.js'
import { messages } from './messages.js'
import {
  accountItems,
  availableModes,
  type MenuEntry,
  menuEntries,
  type Nav,
  type NavItem,
  type NavMode,
  type NavSlot,
} from './nav.js'
import { NavCount, sumCounts, useNavCounts } from './nav-counts.js'

type Rendered = { entry: MenuEntry; active: boolean }

function NavLink({ entry, active }: Rendered) {
  const Icon = entry.icon
  const { count, strong } = sumCounts(entry.items, useNavCounts())
  return (
    <li>
      <Link to={entry.to} className={active ? 'on' : undefined} aria-current={active ? 'page' : undefined}>
        <Icon aria-hidden="true" />
        <span>{entry.label}</span>
        <NavCount count={count} strong={strong} />
      </Link>
    </li>
  )
}

function GatedNavLink({ useVisible, ...rendered }: Rendered & { useVisible: () => boolean }) {
  return useVisible() ? <NavLink {...rendered} /> : null
}

function NavEntryItem(rendered: Rendered) {
  const useVisible = rendered.entry.items[0]?.useVisible
  return useVisible ? <GatedNavLink useVisible={useVisible} {...rendered} /> : <NavLink {...rendered} />
}

const notices: Partial<Record<NavSlot, { closed: string; open: string }>> = messages.nav.notices

function AccountNotice({ text }: { text: string }) {
  return (
    <span className="sb-notice">
      <StatusDot status="warn" />
      {text}
    </span>
  )
}

function AccountMenu({
  items,
  active,
  session,
  suffix,
  onSignOut,
}: {
  items: readonly NavItem[]
  active: NavItem | undefined
  session: Session
  suffix: string | null
  onSignOut: () => void
}) {
  const counts = useNavCounts()
  const noticeOf = (item: NavItem) => ((counts[item.slot] ?? 0) > 0 ? notices[item.slot] : undefined)
  const warning = items.map(noticeOf).find(Boolean)
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger className={active?.group === 'account' ? 'sb-me on' : 'sb-me'}>
        <Avatar name={session.person.name} personId={session.person.id} size="sm" />
        <span className="sb-me-text">
          <span className="e-visually-hidden">{`${messages.account}: `}</span>
          <span className="sb-me-name">
            {suffix ? `${displayName(session)} · ${suffix}` : session.person.name}
          </span>
          {warning ? <AccountNotice text={warning.closed} /> : null}
        </span>
        <CaretUpDown aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="start" className="sb-account">
        {items.map((item) => {
          const Icon = item.icon
          const notice = noticeOf(item)
          return (
            <DropdownMenuItem key={item.slot} asChild>
              <Link to={item.to} aria-current={item.slot === active?.slot ? 'page' : undefined}>
                <Icon aria-hidden="true" />
                {item.label}
                {notice ? <AccountNotice text={notice.open} /> : null}
              </Link>
            </DropdownMenuItem>
          )
        })}
        {items.length > 0 ? <DropdownMenuSeparator /> : null}
        <DropdownMenuItem onSelect={onSignOut}>
          <SignOut aria-hidden="true" />
          {messages.signOut}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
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
  const groups = nav[mode].filter((group) => group.id !== 'account')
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
      <nav className={mode === 'me' ? 'sb-nav is-me' : 'sb-nav'} aria-label={messages.mainNav}>
        {groups.map((group) => (
          <div key={group.id} className={group.id === 'footer' ? 'sb-section sb-section-foot' : 'sb-section'}>
            {group.label ? (
              <h2 className="sb-grp" id={`nav-group-${group.id}`}>
                {group.label}
              </h2>
            ) : null}
            <ul aria-labelledby={group.label ? `nav-group-${group.id}` : undefined}>
              {menuEntries(group.items).map((entry) => (
                <NavEntryItem
                  key={entry.id}
                  entry={entry}
                  active={entry.items.some((item) => item.slot === active?.slot)}
                />
              ))}
            </ul>
          </div>
        ))}
      </nav>
      <AccountMenu
        items={accountItems(nav)}
        active={active}
        session={session}
        suffix={mode === 'people_ops' ? messages.peopleOpsSuffix[opsTeamOf(session)] : null}
        onSignOut={onSignOut}
      />
    </div>
  )
}
