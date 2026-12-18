import type { ReactNode } from 'react'
import { type Status, StatusDot } from '../../ui/status-dot.js'

export function AccountRow({
  icon,
  title,
  what,
  status,
  state,
  actions,
  children,
}: {
  icon: ReactNode
  title: string
  what: string
  status: Status
  state: ReactNode
  actions?: ReactNode
  children?: ReactNode
}) {
  return (
    <div className="rc-account">
      <span className="rc-account-logo" aria-hidden="true">
        {icon}
      </span>
      <div className="rc-account-text">
        <h3>{title}</h3>
        <p className="rc-account-what">{what}</p>
        <p className="rc-account-state">
          <StatusDot status={status} />
          <span>{state}</span>
        </p>
        {children}
      </div>
      {actions ? <div className="rc-account-actions">{actions}</div> : null}
    </div>
  )
}

export function AccountRowLoading({ icon, title, what }: { icon: ReactNode; title: string; what: string }) {
  return (
    <AccountRow
      icon={icon}
      title={title}
      what={what}
      status="idle"
      state={<i className="sk-bone rc-bone-mailbox" aria-hidden="true" />}
      actions={<i className="sk-bone rc-bone-button" aria-hidden="true" />}
    />
  )
}
