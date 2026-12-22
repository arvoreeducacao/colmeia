import { interpolate } from '../../i18n/format.js'
import { HelpTip } from '../../ui/help-tip.js'
import type { CallBoardRow, TeamAverages } from './api/schemas.js'
import { formatScore } from './format.js'
import { messages } from './messages.js'

const text = messages.teamAverages

const plain = (value: string) => value.trim().toLocaleLowerCase('pt-BR').replace(/\s+/g, ' ')
const round = (value: number) => Math.round(value * 10) / 10

export type ScenarioAverage = TeamAverages['scenarios'][number]

export function averageOf(averages: TeamAverages | null, title: string): ScenarioAverage | null {
  return averages?.scenarios.find((scenario) => plain(scenario.title) === plain(title)) ?? null
}

export function criterionAverage(scenario: ScenarioAverage | null, question: string): number | null {
  return scenario?.criteria.find((item) => plain(item.question) === plain(question))?.average ?? null
}

export function signedGap(score: number, average: number): string {
  const gap = round(round(score) - round(average))
  if (gap === 0) return text.same
  return `${gap > 0 ? '+' : '−'}${formatScore(Math.abs(gap))}`
}

export function gapInWords(score: number, average: number): string {
  const gap = round(round(score) - round(average))
  if (gap === 0) return text.equal
  return interpolate(gap > 0 ? text.above : text.below, { gap: formatScore(Math.abs(gap)) })
}

export function TeamAveragesLine({
  averages,
  rows,
}: {
  averages: TeamAverages | null
  rows: readonly CallBoardRow[]
}) {
  const titles = [...new Set(rows.flatMap((row) => row.calls.map((call) => call.title)))]
  if (!averages || titles.length === 0) return null
  const known = titles.flatMap((title) => averageOf(averages, title) ?? [])
  return (
    <div className="rc-team-average">
      <span className="rc-team-average-name">
        {text.title} <HelpTip label={text.title} text={text.help} />
      </span>
      {known.length > 0 ? (
        <ul>
          {known.map((scenario) => (
            <li key={scenario.title}>
              {scenario.title} <b className="e-num">{formatScore(scenario.overall.average)}</b>
            </li>
          ))}
        </ul>
      ) : (
        <span>{averages.available ? text.few : text.unavailable}</span>
      )}
    </div>
  )
}
