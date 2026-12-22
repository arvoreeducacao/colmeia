import { Check } from '@phosphor-icons/react'
import { type ReactNode, useId } from 'react'
import { interpolate, plural } from '../../i18n/format.js'
import { StatusDot } from '../../ui/status-dot.js'
import type { CodingAttempt, CodingPrepReport } from './api/schemas.js'
import { formatDollars } from './coding.js'
import { agentLabel, agentNames } from './live-agents.js'
import { messages } from './messages.js'
import { type MinuteKind, minuteKinds, minuteStrip, parallelism, producedBy } from './parallel.js'
import { MAIN_AGENT, type Turn } from './turns.js'

const text = messages.coding.report

export function duration(ms: number): string {
  const seconds = Math.round(ms / 1000)
  if (seconds < 60) return `${seconds} s`
  const minutes = Math.floor(seconds / 60)
  return minutes < 10 && seconds % 60 ? `${minutes} min ${seconds % 60} s` : `${Math.round(seconds / 60)} min`
}

function Section({ title, aside, children }: { title: string; aside?: string; children: ReactNode }) {
  const titleId = useId()
  return (
    <section className="rc-coding-section" aria-labelledby={titleId}>
      <h3 id={titleId} className="rc-brief-label rc-report-title">
        {title}
        {aside ? <small>{aside}</small> : null}
      </h3>
      {children}
    </section>
  )
}

function dayOf(iso: string): string {
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(iso))
}

export function PrepSection({ prep }: { prep: CodingPrepReport | null }) {
  if (!prep || (!prep.sections.length && !prep.practice)) return null
  const copy = text.prep
  const read = prep.sections.filter((section) => section.read).length
  const { practice } = prep
  return (
    <Section
      title={copy.title}
      aside={
        prep.openedAt && prep.seenAt
          ? interpolate(copy.opened, { opened: dayOf(prep.openedAt), seen: dayOf(prep.seenAt) })
          : copy.notOpened
      }
    >
      <div className="rc-prep-report">
        {prep.sections.length ? (
          <div>
            <p>{copy.kit}</p>
            <b className="e-num">{interpolate(copy.read, { read, total: prep.sections.length })}</b>
            <ul>
              {prep.sections.map((section) => (
                <li key={section.title} className={section.read ? 'on' : undefined}>
                  {section.read ? <Check weight="bold" aria-hidden="true" /> : null}
                  <span>
                    {section.title}
                    <span className="e-visually-hidden">
                      {' '}
                      · {section.read ? copy.sectionRead : copy.sectionUnread}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        <div>
          <p>{copy.practice}</p>
          {practice ? (
            <>
              <b className="e-num">
                {interpolate(copy.practised, {
                  time: plural(practice.minutes, copy.minutes),
                  prompts: plural(practice.prompts, messages.live.agents.prompts),
                })}
              </b>
              <small>
                {practice.free ? copy.free : (practice.title ?? copy.onChallenge)} ·{' '}
                {practice.running ? copy.running : copy.ended}
              </small>
            </>
          ) : (
            <small>{prep.practiceOffered ? copy.notPractised : copy.notOffered}</small>
          )}
        </div>
      </div>
    </Section>
  )
}

function Legend({ items }: { items: readonly { kind: string; label: string }[] }) {
  return (
    <ul className="rc-report-legend">
      {items.map((item) => (
        <li key={item.kind}>
          <i className={`rc-minute ${item.kind}`} aria-hidden="true" />
          {item.label}
        </li>
      ))}
    </ul>
  )
}

export function MinuteSection({
  attempt,
  turns,
  now,
}: {
  attempt: CodingAttempt
  turns: readonly Turn[]
  now: Date
}) {
  const copy = text.minutes
  const strip = minuteStrip(
    attempt,
    turns.map((turn) => turn.at),
    now,
  )
  const count = (kind: MinuteKind) => strip.filter((item) => item === kind).length
  const pasted = attempt.pastes.filter((paste) => paste.data.source === 'editor').length
  const summary = minuteKinds
    .filter((kind) => count(kind))
    .map((kind) => `${copy.kinds[kind]}: ${count(kind)}`)
    .join(', ')
  return (
    <Section title={copy.title} aside={interpolate(copy.aside, { minutes: strip.length })}>
      <div
        className="rc-minutes"
        role="img"
        aria-label={interpolate(copy.label, { summary })}
        style={{ gridTemplateColumns: `repeat(${strip.length}, minmax(0, 1fr))` }}
      >
        {[...strip.entries()].map(([index, kind]) => (
          <i
            key={index}
            className={`rc-minute ${kind}`}
            title={interpolate(copy.minute, { minute: index + 1, what: copy.kinds[kind] })}
          />
        ))}
      </div>
      <Legend items={minuteKinds.map((kind) => ({ kind, label: copy.kinds[kind] }))} />
      {pasted ? (
        <p className="rc-report-warn">
          <StatusDot status="warn" />
          {plural(pasted, copy.pasted)}
        </p>
      ) : null}
    </Section>
  )
}

export function ParallelSection({
  attempt,
  turns,
  now,
}: {
  attempt: CodingAttempt
  turns: readonly Turn[]
  now: Date
}) {
  if (!attempt.agents.length) return null
  const copy = text.parallel
  const data = parallelism(attempt, turns, now)
  const names = agentNames(attempt.agents)
  const span = Math.max(1, data.end - data.start)
  const place = (from: number, to: number) => ({
    left: `${((from - data.start) / span) * 100}%`,
    width: `${(Math.max(0, to - from) / span) * 100}%`,
  })
  const merged = attempt.agents.filter((agent) => agent.mergedAt).length
  const extra = attempt.agents.length
  const facts = [
    { label: copy.extra, value: String(extra), foot: copy.extraFoot },
    { label: copy.peak, value: String(data.peak), foot: data.peak > 1 ? copy.peakFoot : copy.peakNone },
    { label: copy.overlap, value: duration(data.overlapMs), foot: copy.overlapFoot },
    { label: copy.merged, value: interpolate(copy.mergedOf, { merged, extra }), foot: copy.mergedFoot },
  ]
  return (
    <Section title={copy.title} aside={interpolate(copy.aside, { count: extra + 1 })}>
      <dl className="rc-live-stats">
        {facts.map((fact) => (
          <div key={fact.label} className="rc-live-stat">
            <dt>{fact.label}</dt>
            <dd className="e-num">
              <b>{fact.value}</b>
              <span className="rc-live-stat-of">{fact.foot}</span>
            </dd>
          </div>
        ))}
      </dl>
      <ul className="rc-lanes" aria-label={copy.lanes}>
        {data.lanes.map((lane) => (
          <li key={lane.key}>
            <span title={agentLabel(names, lane.key)}>{agentLabel(names, lane.key)}</span>
            <span className="rc-lane" aria-hidden="true">
              <i className="rc-minute waiting" style={place(lane.openedAt, lane.until)} />
              {lane.spans.map((item) => (
                <i
                  key={item.start}
                  className="rc-minute writing"
                  style={place(item.start, item.end)}
                  title={interpolate(copy.worked, { time: duration(item.end - item.start) })}
                />
              ))}
            </span>
          </li>
        ))}
      </ul>
      <Legend
        items={[
          { kind: 'writing', label: copy.working },
          { kind: 'waiting', label: copy.waiting },
        ]}
      />
      <div className="rc-lanes-table">
        <table>
          <thead>
            <tr>
              <th scope="col">{copy.columns.agent}</th>
              <th scope="col" className="e-num">
                {copy.columns.prompts}
              </th>
              <th scope="col" className="e-num">
                {copy.columns.worked}
              </th>
              <th scope="col" className="e-num">
                {copy.columns.waited}
              </th>
              <th scope="col" className="e-num">
                {copy.columns.cost}
              </th>
              <th scope="col">{copy.columns.result}</th>
            </tr>
          </thead>
          <tbody>
            {data.lanes.map((lane) => {
              const agent = attempt.agents.find((item) => item.key === lane.key)
              const made = agent ? producedBy(agent) : null
              return (
                <tr key={lane.key}>
                  <th scope="row">{agentLabel(names, lane.key)}</th>
                  <td className="e-num">{lane.prompts}</td>
                  <td className="e-num">{duration(lane.workingMs)}</td>
                  <td className="e-num">{duration(lane.waitingMs)}</td>
                  <td className="e-num">{formatDollars(lane.costUsd)}</td>
                  <td>
                    {lane.key === MAIN_AGENT || !agent
                      ? copy.project
                      : [
                          agent.mergedAt ? copy.isMerged : copy.notMerged,
                          ...(made
                            ? [
                                `${plural(made.files, copy.files)} ${interpolate(messages.coding.lines, { added: made.added, removed: made.removed })}`,
                              ]
                            : []),
                        ].join(' · ')}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </Section>
  )
}
