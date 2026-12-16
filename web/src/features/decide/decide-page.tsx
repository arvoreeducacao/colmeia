import { Tray, WarningCircle } from '@phosphor-icons/react'
import { useCallback, useMemo, useState } from 'react'
import { type Resource, useResource } from '../../api/use-resource.js'
import { interpolate } from '../../i18n/format.js'
import { useSession } from '../../session/session-context.js'
import { PageHeader } from '../../shell/page-header.js'
import { ButtonLink } from '../../ui/button.js'
import { Card } from '../../ui/card.js'
import { FilterTabs } from '../../ui/filter-tabs.js'
import { Skeleton } from '../../ui/skeleton.js'
import { useRecruiting } from '../recruiting/recruiting-context.js'
import {
  countByArea,
  type Decision,
  type DecisionArea,
  type DecisionsResult,
  decisionAreas,
  loadDecisions,
} from './decisions.js'
import { decideMessages as t } from './messages.js'
import { present } from './view.js'

type Filter = 'all' | DecisionArea

export function useDecisions(): Resource<DecisionsResult> {
  const session = useSession()
  const { client } = useRecruiting()
  const load = useCallback((signal: AbortSignal) => loadDecisions(session, client, signal), [session, client])
  return useResource(load)
}

function DecisionRow({ decision, primary }: { decision: Decision; primary: boolean }) {
  const view = present(decision)
  const Icon = view.icon
  return (
    <li className="dc-row">
      <span className="dc-icon" aria-hidden="true">
        <Icon />
      </span>
      <div className="dc-text">
        <h3 className="dc-title">{view.title}</h3>
        {view.detail ? <p className="dc-detail">{view.detail}</p> : null}
        {view.facts.length > 0 ? (
          <ul className="dc-facts">
            {view.facts.map((fact) => (
              <li key={fact.text} className={fact.tone === 'warn' ? 'dc-fact dc-fact-warn' : 'dc-fact'}>
                {fact.tone === 'warn' ? <WarningCircle aria-hidden="true" /> : null}
                {fact.text}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      <ButtonLink to={view.to} variant={primary ? 'primary' : 'default'} className="dc-action">
        {view.action}
      </ButtonLink>
    </li>
  )
}

function failedLine(failed: readonly DecisionArea[]): string | null {
  if (failed.length === 0) return null
  const areas = new Intl.ListFormat('pt-BR', { type: 'conjunction' }).format(
    failed.map((area) => t.areas[area].toLowerCase()),
  )
  return interpolate(t.failed, { areas })
}

export function DecideBox({ result }: { result: DecisionsResult }) {
  const [filter, setFilter] = useState<Filter>('all')
  const counts = useMemo(() => countByArea(result.decisions), [result.decisions])
  const total = result.decisions.length
  const tabs = useMemo(
    () => [
      { id: 'all' as const, label: t.all, count: total },
      ...decisionAreas
        .filter((area) => counts[area] > 0)
        .map((area) => ({ id: area, label: t.areas[area], count: counts[area] })),
    ],
    [counts, total],
  )
  const current: Filter = filter !== 'all' && counts[filter] === 0 ? 'all' : filter
  const shown =
    current === 'all' ? result.decisions : result.decisions.filter((decision) => decision.area === current)
  const failed = failedLine(result.failed)

  return (
    <div className="dc">
      <div className="dc-head">
        <h2 className="dc-h1">
          {t.title}
          {total > 0 ? <span className="dc-count">{total}</span> : null}
        </h2>
      </div>
      {failed ? (
        <p className="dc-failed" role="status">
          <WarningCircle aria-hidden="true" />
          {failed}
        </p>
      ) : null}
      {total === 0 ? (
        <Card className="dc-empty">
          <span className="dc-empty-icon" aria-hidden="true">
            <Tray />
          </span>
          <h3 className="dc-title">{t.empty.title}</h3>
          <p className="dc-detail">{t.empty.text}</p>
        </Card>
      ) : (
        <>
          {tabs.length > 2 ? (
            <FilterTabs label={t.tabsLabel} tabs={tabs} value={current} onChange={setFilter} />
          ) : null}
          <Card className="dc-list">
            <ul>
              {shown.map((decision, index) => (
                <DecisionRow key={decision.id} decision={decision} primary={index === 0} />
              ))}
            </ul>
          </Card>
        </>
      )}
    </div>
  )
}

export function DecidePage() {
  const resource = useDecisions()
  return (
    <>
      <PageHeader title={t.title} />
      <div className="e-body">
        {resource.status === 'loading' ? <Skeleton shape="list" label={t.loading} /> : null}
        {resource.status === 'error' ? (
          <p className="dc-failed" role="alert">
            <WarningCircle aria-hidden="true" />
            {t.failedAll}
          </p>
        ) : null}
        {resource.status === 'ready' ? <DecideBox result={resource.data} /> : null}
      </div>
    </>
  )
}
