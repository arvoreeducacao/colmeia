import { Check, Checks, WarningCircle } from '@phosphor-icons/react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router'
import { type Resource, useResource } from '../../api/use-resource.js'
import { interpolate, plural } from '../../i18n/format.js'
import { useSession } from '../../session/session-context.js'
import { PageHeader } from '../../shell/page-header.js'
import { AiMark, RollNumber } from '../../ui/ai.js'
import { ButtonLink } from '../../ui/button.js'
import { EmptyState, ErrorState } from '../../ui/empty-state.js'
import { Select } from '../../ui/select.js'
import { Bone } from '../../ui/skeleton.js'
import { StatusDot } from '../../ui/status-dot.js'
import { useRecruiting } from '../recruiting/recruiting-context.js'
import {
  caringAreas,
  countByArea,
  type Decision,
  type DecisionArea,
  type DecisionsResult,
  decisionAreas,
  joinDecisions,
  type LiveRun,
} from './decisions.js'
import { decideMessages as t } from './messages.js'
import { calendarDay, groupByUrgency, type Ranked, rank } from './urgency.js'
import { type DecisionView, dayMonth, present } from './view.js'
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
  const load = useCallback(() => {
    void round
    return joinDecisions(session, client)
  }, [session, client, round])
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

function Facts({ facts }: { facts: DecisionView['facts'] }) {
  if (facts.length === 0) return null
  return (
    <ul className="dc-facts">
      {facts.map((fact) => (
        <li key={fact.text} className={fact.tone ? `dc-fact is-${fact.tone}` : 'dc-fact'}>
          {fact.tone === 'risk' ? <WarningCircle aria-hidden="true" /> : null}
          {fact.tone === 'ai' ? <AiMark /> : null}
          {fact.text}
        </li>
      ))}
    </ul>
  )
}

function dueFact(ranked: Ranked | undefined, today: string): DecisionView['facts'] {
  if (!ranked?.due || ranked.decision.area === 'probation') return []
  if (ranked.overdue) return [{ text: interpolate(t.due.late, { date: dayMonth(ranked.due) }), tone: 'risk' }]
  if (ranked.due === today) return [{ text: t.due.today }]
  return []
}

function DecisionRow({ shown, ranked, today }: { shown: Shown; ranked?: Ranked; today: string }) {
  const { decision, state } = shown
  const base = present(decision)
  const view = { ...base, facts: [...dueFact(ranked, today), ...base.facts] }
  return (
    <li className={rowClass[state]} aria-hidden={state === 'leaving' ? true : undefined}>
      <div className="dc-text">
        <p className="dc-area">{t.areas[decision.area]}</p>
        <h4 className="dc-title">{view.title}</h4>
        {view.detail ? <p className="dc-detail">{view.detail}</p> : null}
        <Facts facts={view.facts} />
      </div>
      <ButtonLink to={view.to} variant="tertiary" className="dc-action">
        {view.action}
      </ButtonLink>
    </li>
  )
}

export function hasHero(decisions: readonly Decision[], today: string): boolean {
  return decisions.length > 0 && Boolean(groupByUrgency(decisions, today).hero)
}

function HeroMemory({ shown }: { shown: boolean }) {
  useEffect(() => rememberHero(shown), [shown])
  return null
}

function Hero({ ranked, today }: { ranked: Ranked; today: string }) {
  const { decision, overdue } = ranked
  const base = present(decision)
  const view = { ...base, facts: [...dueFact(ranked, today), ...base.facts] }
  return (
    <section className="dc-hero" aria-labelledby="dc-hero-title">
      <p className="dc-hero-eyebrow">
        {overdue ? <StatusDot status="risk" /> : null}
        <span>{t.urgent}</span>
        <span className="dc-hero-area">· {t.areas[decision.area]}</span>
      </p>
      <h3 className="dc-hero-title" id="dc-hero-title">
        {view.title}
      </h3>
      {view.detail ? <p className="dc-hero-detail">{view.detail}</p> : null}
      <Facts facts={view.facts} />
      <ButtonLink to={view.to} variant="primary" className="dc-hero-action">
        {view.action}
      </ButtonLink>
    </section>
  )
}

function LiveBlock({ live }: { live: readonly LiveRun[] }) {
  const [run, ...rest] = live
  if (!run) return null
  return (
    <div className="dc-live">
      <Link to={run.to} className="dc-live-run">
        {run.title}
      </Link>
      <ol className="dc-live-steps">
        {run.steps.map((step) => (
          <li key={step.key} className={`dc-live-step is-${step.state}`}>
            <span className="dc-live-mark" aria-hidden="true">
              {step.state === 'done' ? <Check weight="bold" /> : null}
            </span>
            <span>
              {step.name}
              <span className="e-visually-hidden">, {t.live.state[step.state]}</span>
            </span>
          </li>
        ))}
      </ol>
      {rest.length > 0 ? <p className="dc-live-more">{plural(rest.length, t.live.more)}</p> : null}
    </div>
  )
}

function CaringLine({ caring }: { caring: DecisionsResult['caring'] }) {
  const line = caringLine(caring)
  if (!line) return <p className="dc-detail">{t.caring.idle}</p>
  const [before, after] = t.caring.line.split('{total}')
  return (
    <div className="dc-caring">
      <p>
        {before}
        <b>{line.total}</b>
        {(after ?? '').replace('{parts}', line.parts)}
      </p>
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
      <h4 className="dc-done-title" id="dc-done-title">
        {t.done.title}
        {total > 0 ? (
          <span className="e-num">
            <RollNumber value={total}>{total.toLocaleString('pt-BR')}</RollNumber>
          </span>
        ) : null}
      </h4>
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

const dateLineFormat = new Intl.DateTimeFormat('pt-BR', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  timeZone: 'America/Sao_Paulo',
})

export function dateLine(now: Date): string {
  const text = dateLineFormat.format(now).replace('-feira', '')
  return text.charAt(0).toLocaleUpperCase('pt-BR') + text.slice(1)
}

export function DecideBox({
  result,
  onRetry,
  now = new Date(),
}: {
  result: DecisionsResult
  onRetry?: () => void
  now?: Date
}) {
  const [filter, setFilter] = useState<Filter>('all')
  const counts = useMemo(() => countByArea(result.decisions), [result.decisions])
  const total = result.decisions.length
  const today = calendarDay(now)
  const options = useMemo(
    () => [
      { value: 'all' as Filter, label: t.allAreas },
      ...decisionAreas
        .filter((area) => counts[area] > 0)
        .map((area) => ({
          value: area as Filter,
          label: interpolate(t.areaOption, { area: t.areas[area], count: counts[area] }),
        })),
    ],
    [counts],
  )
  const current: Filter = filter !== 'all' && counts[filter] === 0 ? 'all' : filter
  const all = useShown(result.decisions)
  const visible = current === 'all' ? all : all.filter((item) => item.decision.area === current)
  const settled = visible.filter((item) => item.state !== 'leaving').map((item) => item.decision)
  const grouped = groupByUrgency(settled, today)
  const forToday = result.decisions.filter((decision) => rank(decision, today).urgency === 'today').length
  const failed = failedLine(result.failed)
  const shownById = new Map(visible.map((item) => [item.decision.id, item]))
  const live = result.live ?? []

  return (
    <div className="dc">
      <header className="dc-head">
        <p className="dc-date">{dateLine(now)}</p>
        <h2 className="dc-h1">{t.title}</h2>
        <div className="dc-summary-row">
          <p className="dc-summary">
            <b>{plural(forToday, t.summary.today)}</b>
            {plural(total, t.summary.total)}
          </p>
          {options.length > 2 ? (
            <Select
              label={t.tabsLabel}
              hideLabel
              size="sm"
              className="dc-area-filter"
              options={options}
              value={current}
              onChange={setFilter}
            />
          ) : null}
        </div>
      </header>
      {failed ? (
        <div className="dc-alert">
          <ErrorState
            compact
            title={failed}
            text={t.failedRest}
            retry={t.retry}
            onRetry={onRetry ?? (() => window.location.reload())}
          />
        </div>
      ) : null}
      <HeroMemory shown={hasHero(result.decisions, today)} />
      {total === 0 ? (
        <div className="dc-empty-area">
          <EmptyState icon={Checks} title={t.empty.title} text={t.empty.text} />
        </div>
      ) : (
        <>
          {grouped.hero ? <Hero ranked={grouped.hero} today={today} /> : null}
          <div className="dc-groups">
            {grouped.groups.map((group) => (
              <section key={group.urgency} className="dc-group" aria-labelledby={`dc-group-${group.urgency}`}>
                <h3 className="dc-group-title" id={`dc-group-${group.urgency}`}>
                  {t.groups[group.urgency]}
                  <span className="e-num">{group.items.length}</span>
                </h3>
                <ul className="dc-list">
                  {group.items.flatMap((ranked) => {
                    const item = shownById.get(ranked.decision.id)
                    return item
                      ? [<DecisionRow key={item.decision.id} shown={item} ranked={ranked} today={today} />]
                      : []
                  })}
                </ul>
              </section>
            ))}
          </div>
        </>
      )}
      <aside className="dc-side" aria-labelledby="dc-side-title">
        <h3 className="dc-side-title" id="dc-side-title">
          {t.live.title}
          <AiMark />
        </h3>
        {live.length > 0 ? <LiveBlock live={live} /> : <CaringLine caring={result.caring} />}
        {result.work ? <DoneList work={result.work} now={now} /> : null}
      </aside>
    </div>
  )
}

const heroKey = 'colmeia.decide.hero'

export function lastHadHero(): boolean {
  try {
    return globalThis.localStorage?.getItem(heroKey) !== 'none'
  } catch {
    return true
  }
}

export function rememberHero(shown: boolean) {
  try {
    if (shown) globalThis.localStorage?.removeItem(heroKey)
    else globalThis.localStorage?.setItem(heroKey, 'none')
  } catch {}
}

function HeroBones() {
  return (
    <div className="dc-hero dc-hero-bones" aria-hidden="true">
      <i className="sk-bone dc-bone-eyebrow" />
      <span className="dc-bone-title">
        <i className="sk-bone" />
        <i className="sk-bone dc-bone-title-wrap" />
      </span>
      <i className="sk-bone dc-bone-detail" />
      <i className="sk-bone dc-bone-facts" />
      <i className="sk-bone dc-bone-action" />
    </div>
  )
}

export function DecideLoading({ now = new Date(), hero = lastHadHero() }: { now?: Date; hero?: boolean }) {
  return (
    <div className="dc" aria-busy="true">
      <header className="dc-head">
        <p className="dc-date">{dateLine(now)}</p>
        <h2 className="dc-h1">{t.title}</h2>
        <div className="dc-summary-row">
          <i className="sk-bone dc-bone-summary" aria-hidden="true" />
          <i className="sk-bone dc-bone-filter" aria-hidden="true" />
        </div>
      </header>
      {hero ? <HeroBones /> : null}
      <div className="dc-groups" role="status" aria-label={t.loading}>
        <section className="dc-group" aria-hidden="true">
          <span className="dc-group-title">
            <Bone width="72px" height={14} />
          </span>
          {['a', 'b', 'c'].map((key, index) => (
            <span key={key} className="dc-bone-row">
              <Bone width="88px" height={8} />
              <Bone width={index === 1 ? '54%' : '68%'} height={14} />
              <Bone width="40%" />
            </span>
          ))}
        </section>
      </div>
      <aside className="dc-side" aria-hidden="true">
        <h3 className="dc-side-title">
          {t.live.title}
          <AiMark />
        </h3>
        <span className="dc-bone-lines">
          <Bone width="92%" />
          <Bone width="60%" />
          <Bone width="70%" />
          <Bone width="56%" />
        </span>
        <span className="dc-bone-done">
          <Bone width="120px" height={12} />
          {['a', 'b', 'c', 'd'].map((key, index) => (
            <span key={key} className="dc-bone-done-row">
              <Bone width="36px" />
              <Bone width={index % 2 ? '58%' : '72%'} />
            </span>
          ))}
        </span>
      </aside>
    </div>
  )
}

export function DecidePage() {
  const { resource, retry } = useDecisionsLoad()
  return (
    <>
      <PageHeader title={t.title} />
      <div className="e-body">
        {resource.status === 'loading' ? <DecideLoading /> : null}
        {resource.status === 'error' ? (
          <ErrorState title={t.failedAll} text={t.failedAllText} retry={t.retry} onRetry={retry} />
        ) : null}
        {resource.status === 'ready' ? <DecideBox result={resource.data} onRetry={retry} /> : null}
      </div>
    </>
  )
}
