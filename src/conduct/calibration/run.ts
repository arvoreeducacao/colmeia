import { readFileSync } from 'node:fs'
import { createModelGateway, loadGatewayConfig } from '../../agents/gateway.js'
import { type ConductFinding, type JudgeInput, judgeConduct, meetingRange } from '../judge.js'

type Person = { name: string; role: string; leads: string[] }

type Case = {
  id: string
  expect: boolean
  setting: 'direct' | 'meeting'
  target?: string
  speakers?: string[]
  forbidden?: string[]
  participants: string[]
  lines: [string, string][]
}

type CaseSet = { people: Record<string, Person>; cases: Case[] }

type Totals = { right: number; falseAlarm: number; missed: number; wrongPerson: number; varied: string[] }

const transcriptOf = (set: CaseSet, item: Case) =>
  item.lines
    .map(([email, text], index) =>
      item.setting === 'direct'
        ? `[${index}] 10:${String(index).padStart(2, '0')} ${email}: ${text}`
        : `[00:${String(index * 20).padStart(2, '0')}] ${set.people[email]?.name ?? email} <${email}>: ${text}`,
    )
    .join('\n')

export function inputOf(set: CaseSet, item: Case): JudgeInput {
  const transcript = transcriptOf(set, item)
  return {
    setting: item.setting,
    participants: item.participants.map((email) => ({
      email,
      name: set.people[email]?.name ?? null,
      title: set.people[email]?.role ?? null,
      leads: set.people[email]?.leads ?? [],
    })),
    transcript,
    validAt:
      item.setting === 'direct'
        ? (at: number) => Number.isInteger(at) && at >= 0 && at < item.lines.length
        : meetingRange(transcript, 5),
  }
}

export function score(item: Case, found: readonly ConductFinding[]) {
  const flagged = found.length > 0
  if (!item.expect) return { flagged, right: !flagged }
  const speakers = new Set(found.map((finding) => finding.speaker))
  const targetRight = item.target?.includes('@')
    ? found.some((finding) => finding.target === item.target)
    : flagged
  const speakerRight =
    (item.speakers ?? []).some((speaker) => speakers.has(speaker)) &&
    !(item.forbidden ?? []).some((speaker) => speakers.has(speaker))
  return { flagged, right: flagged && targetRight && speakerRight }
}

async function main() {
  const file = process.argv[2] ?? 'final.json'
  const runs = Number(process.argv[3] ?? 3)
  const set = JSON.parse(readFileSync(new URL(`./${file}`, import.meta.url), 'utf8')) as CaseSet
  const config = loadGatewayConfig()
  if (!config) throw new Error('The AI gateway is not configured')
  const gateway = createModelGateway(config, { onUsage: () => {} })
  const totals: Totals = { right: 0, falseAlarm: 0, missed: 0, wrongPerson: 0, varied: [] }
  for (const item of set.cases) {
    const results = []
    for (let run = 0; run < runs; run += 1) {
      const found = await judgeConduct(gateway, inputOf(set, item))
      results.push({
        ...score(item, found),
        found: found.map((finding) => `${finding.category}:${finding.speaker}->${finding.target}`),
      })
    }
    for (const result of results) {
      if (result.right) totals.right += 1
      else if (!item.expect) totals.falseAlarm += 1
      else if (!result.flagged) totals.missed += 1
      else totals.wrongPerson += 1
    }
    if (new Set(results.map((result) => result.right)).size > 1) totals.varied.push(item.id)
    console.log(JSON.stringify({ id: item.id, expect: item.expect, results }))
  }
  console.log(JSON.stringify({ file, runs, cases: set.cases.length, totals }))
}

if (import.meta.url === `file://${process.argv[1]}`) await main()
