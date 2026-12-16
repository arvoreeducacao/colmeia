import { CaretRight } from '@phosphor-icons/react'
import { type ReactNode, useEffect } from 'react'
import { Link, useSearchParams } from 'react-router'
import { pageTitle } from '../../shell/page-header.js'
import type { Contact, PeriodKey } from './api.js'
import { periodKeys } from './api.js'
import { messages } from './messages.js'
import { contactMark, periodFrom } from './view.js'

export function usePeriod(): [PeriodKey, (period: PeriodKey) => void] {
  const [params, setParams] = useSearchParams()
  const period = periodFrom(params.get('period'))
  const change = (next: PeriodKey) =>
    setParams(
      (current) => {
        const fresh = new URLSearchParams(current)
        if (next === '15d') fresh.delete('period')
        else fresh.set('period', next)
        return fresh
      },
      { replace: true },
    )
  return [period, change]
}

export function PeriodSwitch({
  value,
  onChange,
}: {
  value: PeriodKey
  onChange: (period: PeriodKey) => void
}) {
  return (
    <fieldset className="e-seg">
      <legend className="e-visually-hidden">{messages.periods.label}</legend>
      {periodKeys.map((key) => (
        <button
          key={key}
          type="button"
          className={key === value ? 'on' : undefined}
          aria-pressed={key === value}
          onClick={() => onChange(key)}
        >
          {messages.periods[key]}
        </button>
      ))}
    </fieldset>
  )
}

export function TopBar({
  title,
  crumb,
  help,
  meta,
  actions,
}: {
  title: string
  crumb?: { label: string; to: string }
  help?: ReactNode
  meta?: ReactNode
  actions?: ReactNode
}) {
  useEffect(() => {
    document.title = pageTitle(title)
  }, [title])
  return (
    <header className="e-top">
      {crumb ? (
        <nav aria-label={crumb.label} className="ld-crumb">
          <Link className="ld-crumb-link" to={crumb.to}>
            {crumb.label}
          </Link>
          <CaretRight aria-hidden="true" />
          <h1 aria-current="page">{title}</h1>
        </nav>
      ) : (
        <div className="ld-title">
          <h1>{title}</h1>
          {help}
        </div>
      )}
      {meta ? <p className="e-top-meta">{meta}</p> : null}
      {actions ? <div className="e-top-actions">{actions}</div> : null}
    </header>
  )
}

export function ScoreBar({ score }: { score: number | null }) {
  return (
    <span className="e-bar ld-score-bar" aria-hidden="true">
      <i style={{ width: `${Math.max(0, Math.min(10, score ?? 0)) * 10}%` }} />
    </span>
  )
}

export function ContactSquares({ contacts }: { contacts: readonly Contact[] }) {
  return (
    <span className="ld-squares" aria-hidden="true">
      {contacts.map((contact) => (
        <i key={contact.person.id} className={`ld-sq ld-sq-${contactMark(contact)}`} />
      ))}
    </span>
  )
}

export function MetBar({ met, total }: { met: number; total: number }) {
  return (
    <span className="e-bar ld-met-bar" aria-hidden="true">
      <i style={{ width: `${total > 0 ? (met / total) * 100 : 0}%` }} />
    </span>
  )
}
