import type { TrainingRecord } from './api.js'
import { messages } from './messages.js'

export function csvCell(value: string): string {
  const guarded = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value
  return /[",\n\r;]/.test(guarded) ? `"${guarded.replaceAll('"', '""')}"` : guarded
}

export function trainingCsv(people: readonly TrainingRecord[], hasPrivacy: boolean): string {
  const columns = messages.proof.csvColumns
  const header = [
    columns.name,
    columns.email,
    columns.stage,
    columns.done,
    columns.total,
    ...(hasPrivacy ? [columns.privacy] : []),
    columns.completed,
  ]
  const lines = people.map((person) => [
    person.name,
    person.email,
    messages.proof.stage[person.stage],
    String(person.done),
    String(person.total),
    ...(hasPrivacy ? [person.privacyDoneOn ?? ''] : []),
    person.completedOn ?? '',
  ])
  return `﻿${[header, ...lines].map((line) => line.map(csvCell).join(',')).join('\r\n')}\r\n`
}

export function downloadText(fileName: string, content: string, type: string): void {
  const url = URL.createObjectURL(new Blob([content], { type }))
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  document.body.append(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}
