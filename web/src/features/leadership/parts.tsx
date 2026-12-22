import { CaretRight, Check, Minus } from '@phosphor-icons/react'
import { type ReactNode, useEffect, useId, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { interpolate } from '../../i18n/format.js'
import { PageTitle, pageTitle } from '../../shell/page-header.js'
import { Tooltip, TooltipContent, TooltipTrigger } from '../../ui/tooltip.js'
import type { Contact, FeedbackCriterion, PeriodKey } from './api.js'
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
        <PageTitle title={title}>
          <div className="ld-title">
            <h1>{title}</h1>
            {help}
          </div>
        </PageTitle>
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

export function CriterionChip({ criterion }: { criterion: FeedbackCriterion }) {
  const id = useId()
  const [open, setOpen] = useState(false)
  const c = messages.leader.criterionTip
  const text = interpolate(criterion.met ? c.met : c.missed, { detail: criterion.detail ?? criterion.name })
  return (
    <Tooltip open={open} onOpenChange={setOpen}>
      <TooltipTrigger
        type="button"
        className={criterion.met ? 'ld-criterion is-met' : 'ld-criterion is-missed'}
        aria-describedby={id}
        onClick={() => setOpen((current) => !current)}
      >
        {criterion.met ? (
          <Check aria-hidden="true" weight="bold" className="ld-criterion-mark" />
        ) : (
          <Minus aria-hidden="true" weight="bold" className="ld-criterion-mark" />
        )}
        {criterion.met ? null : <span className="e-visually-hidden">{c.missedLabel}</span>}
        {criterion.name}
        <span id={id} className="e-visually-hidden">
          {text}
        </span>
      </TooltipTrigger>
      <TooltipContent side="top" aria-hidden="true">
        {text}
      </TooltipContent>
    </Tooltip>
  )
}
