import { LockSimple } from '@phosphor-icons/react'
import { type ReactNode, useState } from 'react'
import { useSearchParams } from 'react-router'
import { formatCalendarDate, interpolate, plural } from '../../i18n/format.js'
import { AiMark } from '../../ui/ai.js'
import { Button } from '../../ui/button.js'
import { TableEmpty } from '../../ui/data-table.js'
import { HelpTip } from '../../ui/help-tip.js'
import { Select } from '../../ui/select.js'
import { type Status, StatusDot } from '../../ui/status-dot.js'
import type {
  GroupQuestion,
  IdentifiedAnswer,
  QuestionStats,
  ResultGroup,
  SurveyResults,
  Theme,
} from './climate-api.js'
import { climateMessages } from './climate-messages.js'

const text = climateMessages.results
const toneDot: Record<Theme['tone'], Status> = { positive: 'ok', mixed: 'warn', negative: 'risk' }

type GroupLike = { key: string; team: { name: string; parentId: string | null } | null }

export const groupName = (group: GroupLike) => group.team?.name ?? text.company

export function orderGroups<T extends GroupLike>(groups: readonly T[]): { group: T; depth: number }[] {
  const keys = new Set(groups.map((group) => group.key))
  const parentOf = (group: T) =>
    group.key === 'company'
      ? null
      : group.team?.parentId && keys.has(group.team.parentId)
        ? group.team.parentId
        : 'company'
  const ordered: { group: T; depth: number }[] = []
  const seen = new Set<string>()
  const visit = (parent: string | null, depth: number) => {
    for (const group of groups) {
      if (seen.has(group.key) || parentOf(group) !== parent) continue
      seen.add(group.key)
      ordered.push({ group, depth })
      visit(group.key, depth + 1)
    }
  }
  visit(null, 0)
  if (!keys.has('company')) visit('company', 0)
  for (const group of groups) if (!seen.has(group.key)) ordered.push({ group, depth: 0 })
  return ordered
}

export function favorableOf(group: ResultGroup): number | null {
  const shares = group.questions.flatMap((question) =>
    question.kind === 'scale' && question.stats ? [question.stats.favorable] : [],
  )
  if (shares.length === 0) return null
  return Math.round(shares.reduce((sum, share) => sum + share, 0) / shares.length)
}

export function enpsOf(group: ResultGroup): number | null {
  return group.questions.find((question) => question.kind === 'nps' && question.stats)?.stats?.score ?? null
}

export const hasNps = (group: ResultGroup) => group.questions.some((question) => question.kind === 'nps')

export function splitOf(stats: QuestionStats) {
  const neutral = Math.max(0, 100 - stats.favorable - stats.unfavorable)
  return { favorable: stats.favorable, neutral, unfavorable: stats.unfavorable }
}

export function topicSections(questions: readonly GroupQuestion[]) {
  const sections: { topic: string | null; questions: GroupQuestion[] }[] = []
  for (const question of questions) {
    if (question.kind === 'open') continue
    const section = sections.find((item) => item.topic === question.topic)
    if (section) section.questions.push(question)
    else sections.push({ topic: question.topic, questions: [question] })
  }
  return sections
}

const percent = (value: number | null) => (value === null ? text.noNumber : `${value}%`)
const signed = (value: number | null) =>
  value === null ? text.noNumber : value > 0 ? `+${value}` : String(value)

function SplitBar({ question, stats }: { question: GroupQuestion; stats: QuestionStats }) {
  const split = splitOf(stats)
  const nps = question.kind === 'nps'
  const parts = [
    {
      key: 'unfavorable',
      value: split.unfavorable,
      label: interpolate(nps ? text.split.detractors : text.split.unfavorable, {
        percent: split.unfavorable,
      }),
    },
    {
      key: 'neutral',
      value: split.neutral,
      label: interpolate(nps ? text.split.passives : text.split.neutral, { percent: split.neutral }),
    },
    {
      key: 'favorable',
      value: split.favorable,
      label: interpolate(nps ? text.split.promoters : text.split.favorable, { percent: split.favorable }),
    },
  ]
  return (
    <div className="cl-bar-wrap">
      <span className="cl-bar" role="img" aria-label={parts.map((part) => part.label).join(', ')}>
        {parts.map((part) =>
          part.value > 0 ? (
            <i key={part.key} className={`cl-bar-${part.key}`} style={{ flexGrow: part.value }} />
          ) : null,
        )}
      </span>
      <span className="cl-bar-legend" aria-hidden="true">
        {parts.map((part) => (
          <span key={part.key}>
            <i className={`cl-key cl-bar-${part.key}`} />
            {part.label}
          </span>
        ))}
      </span>
    </div>
  )
}

export const oneDecimal = (value: number) =>
  value.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })

function QuestionResult({ question, min }: { question: GroupQuestion; min: number }) {
  const stats = question.stats
  return (
    <li className="cl-result">
      <div className="cl-result-q">
        <span className="cl-result-text">{question.text}</span>
        <span className="e-muted cl-small">{plural(question.answered, text.answers)}</span>
      </div>
      <div className="cl-result-bar">
        {stats ? (
          <SplitBar question={question} stats={stats} />
        ) : (
          <p className="e-muted cl-hidden-note">
            <LockSimple aria-hidden="true" />
            {interpolate(text.tooFew, { min })}
          </p>
        )}
      </div>
      <span className="cl-score">
        {stats ? (
          <>
            <b className="e-num">{question.kind === 'nps' ? signed(stats.score) : oneDecimal(stats.mean)}</b>
            <span className="e-muted">{question.kind === 'nps' ? text.enps : text.ofFive}</span>
          </>
        ) : (
          <b className="e-num e-muted">{text.noNumber}</b>
        )}
      </span>
    </li>
  )
}

function Themes({
  group,
  min,
  open,
  reread,
}: {
  group: ResultGroup
  min: number
  open: boolean
  reread?: (again: boolean) => ReactNode
}) {
  const items = group.themes?.items ?? []
  return (
    <section className="cl-themes" aria-labelledby={`cl-themes-${group.key}`}>
      <h3 className="cl-group-h" id={`cl-themes-${group.key}`}>
        <AiMark />
        {text.themes}
        <HelpTip label={text.themes} text={text.themesHelp} />
      </h3>
      {group.themes && items.length > 0 ? (
        <>
          <ul className="cl-theme-list">
            {items.map((theme) => (
              <li key={theme.title} className="cl-theme">
                <span className="cl-theme-head">
                  <StatusDot status={toneDot[theme.tone]} label={climateMessages.tone[theme.tone]} />
                  <b>{theme.title}</b>
                </span>
                <p>{theme.summary}</p>
                <span className="e-muted cl-small">
                  {climateMessages.tone[theme.tone]} · {plural(theme.answers, text.themeAnswers)}
                </span>
              </li>
            ))}
          </ul>
          <p className="e-muted cl-small">
            {interpolate(text.themesRead, {
              date: formatCalendarDate(group.themes.readAt.slice(0, 10)),
              answers: plural(group.themes.answers, text.written),
            })}
          </p>
        </>
      ) : (
        <p className="e-muted cl-small">
          {group.themes
            ? text.themesEmpty
            : open
              ? text.themesWaiting
              : interpolate(text.themesNone, { min })}
        </p>
      )}
      {reread ? reread(Boolean(group.themes)) : null}
    </section>
  )
}

function Identified({
  answers,
  questions,
}: {
  answers: readonly IdentifiedAnswer[]
  questions: readonly GroupQuestion[]
}) {
  const [shown, setShown] = useState(false)
  const t = text.identified
  const byKey = new Map(questions.map((question) => [question.key, question]))
  const answerOf = (item: IdentifiedAnswer['answers'][number]) => {
    const written = item.text?.trim()
    if (written) return written
    if (item.value === null) return t.skipped
    const kind = byKey.get(item.key)?.kind
    return kind === 'scale' || kind === 'nps'
      ? interpolate(t.valueOf, { value: item.value, max: kind === 'nps' ? 10 : 5 })
      : String(item.value)
  }
  return (
    <section className="cl-identified" aria-labelledby="cl-identified-title">
      <h3 className="cl-group-h" id="cl-identified-title">
        {t.title}
        <HelpTip label={t.title} text={t.help} />
      </h3>
      {answers.length === 0 ? (
        <p className="e-muted cl-small">{t.none}</p>
      ) : (
        <>
          <Button size="sm" aria-expanded={shown} onClick={() => setShown((current) => !current)}>
            {shown ? t.hide : interpolate(t.show, { count: answers.length })}
          </Button>
          {shown ? (
            <ul className="cl-named">
              {answers.map((answer, index) => (
                <li key={answer.person?.id ?? `unknown-${index}`}>
                  <b>{answer.person?.name ?? t.unknown}</b>
                  {answer.team ? <span className="e-muted"> · {answer.team}</span> : null}
                  <dl>
                    {answer.answers.map((item) => (
                      <div key={item.key}>
                        <dt>{byKey.get(item.key)?.text ?? item.key}</dt>
                        <dd>{answerOf(item)}</dd>
                      </div>
                    ))}
                  </dl>
                </li>
              ))}
            </ul>
          ) : null}
        </>
      )}
    </section>
  )
}

function GroupList({
  groups,
  value,
  min,
  onChange,
}: {
  groups: readonly { group: ResultGroup; depth: number }[]
  value: string
  min: number
  onChange: (key: string) => void
}) {
  return (
    <nav className="cl-side-groups" aria-labelledby="cl-groups-title">
      <h2 className="cl-group-h" id="cl-groups-title">
        {text.groups}
        <HelpTip label={text.groups} text={interpolate(text.groupsHelp, { min })} />
      </h2>
      <ul>
        {groups.map(({ group, depth }) => {
          const on = group.key === value
          const favorable = favorableOf(group)
          return (
            <li key={group.key}>
              <button
                type="button"
                className={on ? 'cl-group on' : 'cl-group'}
                aria-current={on ? 'true' : undefined}
                style={{ paddingLeft: `${8 + depth * 14}px` }}
                onClick={() => onChange(group.key)}
              >
                <span className="cl-group-text">
                  <b>{groupName(group)}</b>
                  <small className="e-num">
                    {interpolate(climateMessages.list.answered, {
                      answered: group.answered,
                      invited: group.invited,
                    })}
                  </small>
                </span>
                <span className="cl-group-score">
                  <b className="e-num">{percent(favorable)}</b>
                  <small>{text.favorableShort}</small>
                </span>
              </button>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}

export function GroupResult({
  group,
  min,
  open,
  reread,
}: {
  group: ResultGroup
  min: number
  open: boolean
  reread?: (again: boolean) => ReactNode
}) {
  const sections = topicSections(group.questions)
  const written = group.questions.filter((question) => question.kind === 'open')
  return (
    <div className="cl-group-result">
      <div className="cl-group-title">
        <h2 className="cl-section-h">{groupName(group)}</h2>
        <span className="e-muted e-num">
          {interpolate(text.answered, { answered: group.answered, invited: group.invited })}
        </span>
      </div>
      <div className="e-kpis cl-kpis">
        <div>
          <b>{percent(group.participation)}</b>
          <span className="cl-kpi-label">
            {text.participation}
            <HelpTip label={text.participation} text={text.participationHelp} />
          </span>
        </div>
        {hasNps(group) ? (
          <div>
            <b>{signed(enpsOf(group))}</b>
            <span className="cl-kpi-label">
              {text.enps}
              <HelpTip label={text.enps} text={text.enpsHelp} />
            </span>
          </div>
        ) : null}
        <div>
          <b>{percent(favorableOf(group))}</b>
          <span className="cl-kpi-label">
            {text.favorable}
            <HelpTip label={text.favorable} text={text.favorableHelp} align="end" />
          </span>
        </div>
      </div>
      {sections.map((section) => (
        <section key={section.topic ?? 'none'} className="cl-topic-section">
          {section.topic ? <h3 className="cl-group-h">{section.topic}</h3> : null}
          <ul className="cl-result-list">
            {section.questions.map((question) => (
              <QuestionResult key={question.key} question={question} min={min} />
            ))}
          </ul>
        </section>
      ))}
      {written.length > 0 ? (
        <section className="cl-topic-section" aria-labelledby={`cl-open-${group.key}`}>
          <h3 className="cl-group-h" id={`cl-open-${group.key}`}>
            {text.openTitle}
          </h3>
          <ul className="cl-result-list">
            {written.map((question) => (
              <li key={question.key} className="cl-result cl-result-open">
                <span className="cl-result-text">{question.text}</span>
                <span className="e-muted cl-small">{plural(question.answered, text.written)}</span>
              </li>
            ))}
          </ul>
          <Themes group={group} min={min} open={open} reread={reread} />
        </section>
      ) : null}
    </div>
  )
}

export function SurveyResultsView({
  results,
  rereadThemes,
  action,
}: {
  results: SurveyResults
  rereadThemes?: (again: boolean) => ReactNode
  action?: ReactNode
}) {
  const [params, setParams] = useSearchParams()
  const min = results.minGroupSize
  const ordered = orderGroups(results.groups)
  const chosen = params.get('group')
  const group = ordered.find((item) => item.group.key === chosen)?.group ?? ordered[0]?.group
  const choose = (key: string) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current)
        next.set('group', key)
        return next
      },
      { replace: true },
    )
  const note =
    results.hiddenGroups > 0 ? (
      <p className="e-muted cl-hidden-note">
        <LockSimple aria-hidden="true" />
        <span>
          {plural(results.hiddenGroups, text.hidden)}
          <HelpTip label={text.anonymityLabel} text={interpolate(text.anonymity, { min })} align="end" />
        </span>
      </p>
    ) : null
  if (!group) {
    return (
      <div className="e-card cl-results-empty">
        <TableEmpty
          title={interpolate(text.nothing.title, { min })}
          text={interpolate(results.survey.status === 'open' ? text.nothing.open : text.nothing.closed, {
            min,
          })}
          action={action}
        />
      </div>
    )
  }
  return (
    <div className="cl-results">
      <div className="cl-results-main">
        {ordered.length > 1 ? (
          <Select
            className="cl-group-select"
            label={text.group}
            options={ordered.map((item) => ({
              value: item.group.key,
              label: groupName(item.group),
            }))}
            value={group.key}
            onChange={choose}
          />
        ) : null}
        <div className="cl-note-narrow">{note}</div>
        <GroupResult group={group} min={min} open={results.survey.status === 'open'} reread={rereadThemes} />
        {results.identified ? <Identified answers={results.identified} questions={group.questions} /> : null}
      </div>
      <aside className="cl-results-side">
        {ordered.length > 1 ? (
          <GroupList groups={ordered} value={group.key} min={min} onChange={choose} />
        ) : null}
        <div className="cl-note-wide">{note}</div>
      </aside>
    </div>
  )
}
