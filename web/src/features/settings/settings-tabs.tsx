import {
  Browser,
  Clock,
  Ear,
  FlowArrow,
  IdentificationBadge,
  LinkSimple,
  Medal,
  Sparkle,
} from '@phosphor-icons/react'
import { NavLink, useLocation } from 'react-router'
import { useSession } from '../../session/session-context.js'
import { useStrip } from '../../ui/strip.js'
import { readsStandout } from '../standout/api.js'
import { messages } from './messages.js'

const tabClass = ({ isActive }: { isActive: boolean }) => (isActive ? 'on' : undefined)

export function SettingsTabs() {
  const session = useSession()
  const strip = useStrip<HTMLElement>(useLocation().pathname)
  return (
    <nav ref={strip} className="sg-tabs" aria-label={messages.tabs.label}>
      <NavLink to="/settings/flows" className={tabClass}>
        <FlowArrow aria-hidden="true" />
        {messages.tabs.flows}
      </NavLink>
      <NavLink to="/settings/listening" className={tabClass}>
        <Ear aria-hidden="true" />
        {messages.tabs.listening}
      </NavLink>
      <NavLink to="/settings/agents" className={tabClass}>
        <Sparkle aria-hidden="true" />
        {messages.tabs.agents}
      </NavLink>
      {readsStandout(session) ? (
        <NavLink to="/settings/standout" className={tabClass}>
          <Medal aria-hidden="true" />
          {messages.tabs.standout}
        </NavLink>
      ) : null}
      <NavLink to="/settings/time-clock" className={tabClass}>
        <Clock aria-hidden="true" />
        {messages.tabs.timeClock}
      </NavLink>
      <NavLink to="/settings/positions" className={tabClass}>
        <IdentificationBadge aria-hidden="true" />
        {messages.tabs.positions}
      </NavLink>
      <NavLink to="/settings/links" className={tabClass}>
        <LinkSimple aria-hidden="true" />
        {messages.tabs.links}
      </NavLink>
      <NavLink to="/settings/public-page" className={tabClass}>
        <Browser aria-hidden="true" />
        {messages.tabs.publicPage}
      </NavLink>
    </nav>
  )
}
