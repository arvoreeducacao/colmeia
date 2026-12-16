import { describe, expect, it } from 'vitest'
import type { Role } from '../core/types.js'
import { examplePeopleIds } from '../org/fixtures.js'
import { exampleProfileData } from './fixtures.js'
import { type HistoryPart, loadHistory } from './history.js'
import { inMemoryProfileSource } from './source.js'

const id = (key: string) => examplePeopleIds[key] as string

function historyOf(subject: string, viewer: string, part: HistoryPart, roles: Role[] = ['employee']) {
  return loadHistory({
    source: inMemoryProfileSource(exampleProfileData),
    viewer: { personId: id(viewer), roles },
    personId: id(subject),
    part,
  })
}

const summaries = (result: Awaited<ReturnType<typeof historyOf>>) =>
  result.status === 'ok' ? result.history.events.map((event) => event.summary) : result.status

describe('person history parts', () => {
  it('gives the leader the position history, newest first, without pay changes', async () => {
    expect(summaries(await historyOf('joana', 'marta', 'positions'))).toEqual([
      'Cargo: Assistente de DP para Analista de DP',
      'Contratação aceita para Assistente de DP',
    ])
  })

  it('gives a leader above the signed reviews, and only them', async () => {
    expect(summaries(await historyOf('lara', 'igor', 'reviews'))).toEqual([
      'Avaliação de meio de ano assinada',
    ])
    expect(summaries(await historyOf('lara', 'henrique', 'reviews'))).toEqual([
      'Avaliação de meio de ano assinada',
    ])
  })

  it('refuses the reviews to a colleague, who still sees the position history', async () => {
    expect(await historyOf('lara', 'diego', 'reviews')).toEqual({ status: 'forbidden' })
    expect(summaries(await historyOf('lara', 'diego', 'positions'))).toEqual([
      'Cargo: Engenheira de Software Júnior para Engenheira de Software',
      'Contratação aceita para Engenheira de Software',
    ])
  })

  it('gives the people team the signed reviews through the development summary', async () => {
    expect(summaries(await historyOf('lara', 'diego', 'reviews', ['employee', 'people_team']))).toEqual([
      'Avaliação de meio de ano assinada',
    ])
  })

  it('answers not found for a person who is not in the base', async () => {
    const result = await loadHistory({
      source: inMemoryProfileSource(exampleProfileData),
      viewer: { personId: id('marta'), roles: ['employee'] },
      personId: '00000000-0000-4000-8000-ffff00000001',
      part: 'positions',
    })
    expect(result).toEqual({ status: 'not_found' })
  })

  it('shows an empty history when nothing was registered', async () => {
    expect(summaries(await historyOf('caetano', 'marta', 'reviews'))).toEqual([])
  })
})
