import { CaretDown, CaretUp, WarningCircle } from '@phosphor-icons/react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router'
import { type Resource, useResource } from '../../api/use-resource.js'
import { interpolate } from '../../i18n/format.js'
import { useSession } from '../../session/session-context.js'
import { PageHeader } from '../../shell/page-header.js'
import { AiMark, RollNumber } from '../../ui/ai.js'
import { ButtonLink } from '../../ui/button.js'
import { Card } from '../../ui/card.js'
import { ErrorState } from '../../ui/empty-state.js'
import { FilterTabs } from '../../ui/filter-tabs.js'
import { Skeleton } from '../../ui/skeleton.js'
import { useRecruiting } from '../recruiting/recruiting-context.js'
import {
  caringAreas,
  countByArea,
  type Decision,
  type DecisionArea,
  type DecisionsResult,
  decisionAreas,
  loadDecisions,
} from './decisions.js'
import { decideMessages as t } from './messages.js'
import { present } from './view.js'
import type { Work } from './work-api.js'
import { caringLine, caringPaths, workPath, workText, workTime } from './work-view.js'

type Filter = 'all' | DecisionArea

export function useDecisions(): Resource<DecisionsResult> {
  return useDecisionsLoad().resource
}

function useDecisionsLoad(): { resource: Resource<DecisionsResult>; retry: () => void } {
  const session = useSession()
  const { client } = useRecruiting()
  const [round, setRound] = useState(0)
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === 'visible') setRound((current) => current + 1)
    }
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('focus', refresh)
    return () => {
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('focus', refresh)
    }
  }, [])
  const load = useCallback(
    (signal: AbortSignal) => {
      void round
      return loadDecisions(session, client, signal)
    },
    [session, client, round],
  )
  const retry = useCallback(() => setRound((current) => current + 1), [])
  return { resource: useResource(load), retry }
}

export const leaveMs = 300

type Shown = { decision: Decision; state: 'still' | 'fresh' | 'leaving' }

export function nextShown(previous: readonly Shown[] | null, decisions: readonly Decision[]): Shown[] {
  if (previous === null) return decisions.map((decision) => ({ decision, state: 'still' }))
  const before = new Set(previous.filter((item) => item.state !== 'leaving').map((item) => item.decision.id))
  const now = new Set(decisions.map((decision) => decision.id))
  const shown: Shown[] = decisions.map((decision) => ({
    decision,
    state: before.has(decision.id) ? 'still' : 'fresh',
  }))
  previous.forEach((item, index) => {
    if (item.state === 'leaving' || now.has(item.decision.id)) return
    shown.splice(Math.min(index, shown.length), 0, { decision: item.decision, state: 'leaving' })
  })
  return shown
}

function useShown(decisions: readonly Decision[]): Shown[] {
  const [shown, setShown] = useState<Shown[]>(() => nextShown(null, decisions))
  const first = useRef(true)
  useEffect(() => {
    if (first.current) {
      first.current = false
      return
    }
    setShown((previous) => nextShown(previous, decisions))
    const id = setTimeout(
      () => setShown((previous) => previous.filter((item) => item.state !== 'leaving')),
      leaveMs,
    )
    return () => clearTimeout(id)
  }, [decisions])
  return shown
}

const rowClass: Record<Shown['state'], string> = {
  still: 'dc-row',
  fresh: 'dc-row e-enter e-fresh',
  leaving: 'dc-row is-leaving',
}

function DecisionRow({ shown, primary }: { shown: Shown; primary: boolean }) {
  const { decision, state } = shown
  const view = present(decision)
  const Icon = view.icon
  return (
    <li className={rowClass[state]} aria-hidden={state === 'leaving' ? true : undefined}>
      <span className="dc-icon" aria-hidden="true">
        <Icon />
      </span>
      <div className="dc-text">
        <h3 className="dc-title">{view.title}</h3>
        {view.detail ? <p className="dc-detail">{view.detail}</p> : null}
        {view.facts.length > 0 ? (
          <ul className="dc-facts">
            {view.facts.map((fact) => (
              <li key={fact.text} className={fact.tone ? `dc-fact is-${fact.tone}` : 'dc-fact'}>
                {fact.tone === 'risk' ? <WarningCircle aria-hidden="true" /> : null}
                {fact.tone === 'ai' ? <AiMark /> : null}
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

function CaringBanner({ caring }: { caring: DecisionsResult['caring'] }) {
  const [open, setOpen] = useState(false)
  const line = caringLine(caring)
  if (!line) return null
  const [before, after] = t.caring.line.split('{total}')
  return (
    <div className="dc-caring">
      <div className="dc-caring-head">
        <AiMark />
        <p>
          {before}
          <b>{line.total}</b>
          {(after ?? '').replace('{parts}', line.parts)}
        </p>
        <button
          type="button"
          className="dc-caring-toggle"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {open ? t.caring.hide : t.caring.show}
          {open ? <CaretUp aria-hidden="true" /> : <CaretDown aria-hidden="true" />}
        </button>
      </div>
      {open ? (
        <ul className="dc-caring-links">
          {caringAreas.flatMap((area) =>
            (caring[area] ?? 0) > 0
              ? [
                  <li key={area}>
                    <Link to={caringPaths[area]}>{t.caring.links[area]}</Link>
                    <span className="e-num">{caring[area]}</span>
                  </li>,
                ]
              : [],
          )}
        </ul>
      ) : null}
    </div>
  )
}

const doneLimit = 5
const freshMs = 2000

const doneKey = (item: Work['items'][number]) => `${item.agent}-${item.action}`

export function freshKeys(previous: ReadonlyMap<string, string> | null, items: Work['items']): Set<string> {
  if (!previous) return new Set()
  return new Set(items.filter((item) => previous.get(doneKey(item)) !== item.lastAt).map(doneKey))
}

function useFresh(items: Work['items']): Set<string> {
  const previous = useRef<ReadonlyMap<string, string> | null>(null)
  const [fresh, setFresh] = useState<Set<string>>(() => new Set())
  useEffect(() => {
    const next = freshKeys(previous.current, items)
    previous.current = new Map(items.map((item) => [doneKey(item), item.lastAt]))
    if (next.size === 0) return
    setFresh(next)
    const timer = setTimeout(() => setFresh(new Set()), freshMs)
    return () => clearTimeout(timer)
  }, [items])
  return fresh
}

function DoneList({ work, now = new Date() }: { work: Work; now?: Date }) {
  const [expanded, setExpanded] = useState(false)
  const items = useMemo(() => [...work.items].sort((a, b) => b.lastAt.localeCompare(a.lastAt)), [work.items])
  const fresh = useFresh(items)
  const total = items.reduce((sum, item) => sum + item.count, 0)
  const shown = expanded ? items : items.slice(0, doneLimit)
  return (
    <section className="dc-done" aria-labelledby="dc-done-title">
      <h3 className="dc-done-title" id="dc-done-title">
        <AiMark />
        {t.done.title}
        {total > 0 ? (
          <span className="e-num">
            <RollNumber value={total}>{total.toLocaleString('pt-BR')}</RollNumber>
          </span>
        ) : null}
      </h3>
      {items.length === 0 ? (
        <p className="dc-detail">{t.done.empty}</p>
      ) : (
        <ul>
          {shown.map((item) => (
            <li
              key={`${doneKey(item)}-${item.lastAt}`}
              className={fresh.has(doneKey(item)) ? 'dc-done-row e-enter e-fresh' : 'dc-done-row'}
            >
              <time className="e-num" dateTime={item.lastAt}>
                {workTime(item.lastAt, now)}
              </time>
              <span>{workText(item)}</span>
              <Link to={workPath(item)}>{t.done.see}</Link>
            </li>
          ))}
        </ul>
      )}
      {items.length > doneLimit ? (
        <button type="button" className="dc-done-more" onClick={() => setExpanded((value) => !value)}>
          {expanded ? t.done.less : interpolate(t.done.more, { count: items.length - doneLimit })}
        </button>
      ) : null}
    </section>
  )
}

function failedLine(failed: readonly DecisionArea[]): string | null {
  if (failed.length === 0) return null
  const areas = new Intl.ListFormat('pt-BR', { type: 'conjunction' }).format(
    failed.map((area) => t.areas[area].toLowerCase()),
  )
  return interpolate(t.failed, { areas })
}

export function DecideBox({ result, onRetry }: { result: DecisionsResult; onRetry?: () => void }) {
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
  const all = useShown(result.decisions)
  const shown = current === 'all' ? all : all.filter((item) => item.decision.area === current)
  const primaryId = shown.find((item) => item.state !== 'leaving')?.decision.id
  const failed = failedLine(result.failed)

  return (
    <div className="dc">
      <div className="dc-head">
        <h2 className="dc-h1">
          {t.title}
          {total > 0 ? (
            <span className="dc-count">
              <RollNumber value={total}>{total.toLocaleString('pt-BR')}</RollNumber>
            </span>
          ) : null}
        </h2>
      </div>
      <CaringBanner caring={result.caring} />
      {failed ? (
        <ErrorState
          compact
          title={failed}
          text={t.failedRest}
          retry={t.retry}
          onRetry={onRetry ?? (() => window.location.reload())}
        />
      ) : null}
      {total === 0 ? (
        <Card className="dc-empty">
          <AiMark />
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
              {shown.map((item) => (
                <DecisionRow key={item.decision.id} shown={item} primary={item.decision.id === primaryId} />
              ))}
            </ul>
          </Card>
        </>
      )}
      {result.work ? <DoneList work={result.work} /> : null}
    </div>
  )
}

export function DecidePage() {
  const { resource, retry } = useDecisionsLoad()
  return (
    <>
      <PageHeader title={t.title} />
      <div className="e-body">
        {resource.status === 'loading' ? <Skeleton shape="list" label={t.loading} /> : null}
        {resource.status === 'error' ? (
          <ErrorState title={t.failedAll} text={t.failedAllText} retry={t.retry} onRetry={retry} />
        ) : null}
        {resource.status === 'ready' ? <DecideBox result={resource.data} onRetry={retry} /> : null}
      </div>
    </>
  )
}
