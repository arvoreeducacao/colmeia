import { describe, expect, it } from 'vitest'
import { exampleDraft } from './fixtures.js'
import { type OpeningHistory, roleSimilarity, similarHistory } from './history.js'
import { draftPrompt, draftSystem } from './prompts.js'
import type { Opening, PastDescription } from './types.js'

const past = (id: string, title: string): PastDescription => ({
  id,
  title,
  teamName: null,
  description: `Text of ${id}`,
  source: 'gupy',
})

function sourceOf(titles: Record<string, string>) {
  const asked: { reasons: string[] } = { reasons: [] }
  const source: OpeningHistory = {
    openings: async () => Object.entries(titles).map(([id, title]) => ({ id, title })),
    descriptions: async (ids) => ids.map((id) => past(id, titles[id] ?? '')),
    rejectionReasons: async (ids) => {
      asked.reasons = [...ids]
      return [{ reason: 'insufficient_knowledge', count: 12 }]
    },
  }
  return { source, asked }
}

describe('similar past openings', () => {
  it('compares the role and not the words every title has', () => {
    expect(roleSimilarity('Analista Financeiro Pleno', 'Analista de Marketing Pleno')).toBe(0)
    expect(roleSimilarity('Pessoa Analista de Implantação', 'Analista de Implantação Sênior')).toBe(1)
    expect(roleSimilarity('SDR Júnior', 'SDR')).toBe(1)
    expect(roleSimilarity('Analista', 'Analista Pleno')).toBe(1)
  })

  it('takes the closest texts and the reasons of the similar openings only', async () => {
    const { source, asked } = sourceOf({
      a: 'Analista de Implantação',
      b: 'Analista Financeiro',
      c: 'Implantação de Escolas',
    })
    const found = await similarHistory(source, 'Analista de Implantação Pleno', [
      { description: past('kept', 'Implantação'), score: 0.4 },
    ])
    expect(found.descriptions.map((item) => item.id)).toEqual(['a', 'c', 'kept'])
    expect(asked.reasons).toEqual(['a', 'c'])
    expect(found.rejections).toEqual([{ reason: 'insufficient_knowledge', count: 12 }])
  })

  it('keeps working without a history or without a similar opening', async () => {
    const known = [{ description: past('kept', 'SDR'), score: 1 }]
    const { source } = sourceOf({ a: 'Analista Financeiro' })
    for (const history of [null, source]) {
      expect(await similarHistory(history, 'SDR', known)).toEqual({
        descriptions: [known[0]?.description],
        rejections: [],
      })
    }
  })

  it('tells the writer to use the reasons for criteria and never to picture a person', () => {
    const system = draftSystem([])
    expect(system).toContain('counts by reason, with no person behind them')
    expect(system).toContain('Never use them to describe the kind of person to hire or to avoid')
    const input = {
      opening: { requestText: 'SDR', title: 'SDR', teamName: null, draft: exampleDraft } as Opening,
      answers: [],
      previousDraft: null,
      pastDescriptions: [],
      teamSize: null,
      lessons: [],
      changeRequest: null,
    }
    expect(
      draftPrompt({ ...input, pastRejections: [{ reason: 'insufficient_knowledge', count: 12 }] }),
    ).toContain('insufficient knowledge: 12')
    expect(draftPrompt(input)).not.toContain('similar past openings stopped')
  })
})
