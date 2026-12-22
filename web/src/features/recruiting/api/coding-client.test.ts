import { describe, expect, it, vi } from 'vitest'
import { ApiError } from '../../../api/fetch-json.js'
import { createHttpRecruitingClient } from './client.js'
import { exampleCodingIds } from './example-coding.js'
import { buildExampleData } from './example-data.js'
import { createMockRecruitingClient } from './mock.js'
import {
  type ChallengeInput,
  challengeInputSchema,
  challengeSchema,
  codingAttemptsSchema,
} from './schemas.js'

const now = new Date('2026-12-15T15:00:00Z')

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

const input: ChallengeInput = {
  title: 'Soma de pedidos',
  brief: 'Corrija a soma dos pedidos.',
  starterFiles: [{ path: 'src/sum.ts', content: 'export const sum = () => 0\n' }],
  setupCommand: null,
  hiddenFiles: [],
  checks: [{ name: 'Soma certa', command: 'node --test' }],
  rubric: 'Explicou a causa.',
  model: 'anthropic/claude-sonnet-5.5',
  durationMinutes: 60,
  budgetUsd: 5,
}

describe('coding challenge shapes', () => {
  it('mirrors the server limits', () => {
    expect(challengeInputSchema.safeParse(input).success).toBe(true)
    expect(challengeInputSchema.safeParse({ ...input, starterFiles: [] }).success).toBe(false)
    expect(challengeInputSchema.safeParse({ ...input, checks: [] }).success).toBe(false)
    expect(challengeInputSchema.safeParse({ ...input, durationMinutes: 120 }).success).toBe(false)
    expect(challengeInputSchema.safeParse({ ...input, budgetUsd: 0.1 }).success).toBe(false)
    expect(
      challengeInputSchema.safeParse({ ...input, starterFiles: [{ path: '../x', content: '' }] }).success,
    ).toBe(false)
    expect(
      challengeInputSchema.safeParse({
        ...input,
        starterFiles: [
          { path: 'a.ts', content: '' },
          { path: 'a.ts', content: '' },
        ],
      }).success,
    ).toBe(false)
  })

  it('reads the example challenges and attempts', () => {
    const data = buildExampleData(now)
    for (const challenge of data.challenges) expect(challengeSchema.parse(challenge)).toEqual(challenge)
    const attempts = data.codingAttempts[exampleCodingIds.stockTrial]
    expect(codingAttemptsSchema.parse({ attempts }).attempts).toHaveLength(3)
  })
})

describe('coding client', () => {
  it('lists, creates and archives challenges on the people team routes', async () => {
    const data = buildExampleData(now)
    const created = { ...input, id: crypto.randomUUID(), status: 'active', createdAt: now.toISOString() }
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ challenges: data.challenges }))
      .mockResolvedValueOnce(jsonResponse({ challenge: created }, 201))
      .mockResolvedValueOnce(jsonResponse({ archived: true }))
    const client = createHttpRecruitingClient(fetcher)
    expect(await client.listChallenges()).toHaveLength(data.challenges.length)
    expect((await client.addChallenge(input)).id).toBe(created.id)
    await client.archiveChallenge(created.id)
    expect(fetcher.mock.calls.map(([url, init]) => [url, init?.method ?? 'GET'])).toEqual([
      ['/api/recruiting/coding/challenges', 'GET'],
      ['/api/recruiting/coding/challenges', 'POST'],
      [`/api/recruiting/coding/challenges/${created.id}`, 'DELETE'],
    ])
    expect(JSON.parse(String(fetcher.mock.calls[1]?.[1]?.body))).toEqual(input)
  })

  it('reads the attempts of a trial', async () => {
    const data = buildExampleData(now)
    const attempts = data.codingAttempts[exampleCodingIds.stockTrial]
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({ attempts }))
    const client = createHttpRecruitingClient(fetcher)
    expect((await client.getCodingTrial(exampleCodingIds.stockTrial)).attempts).toHaveLength(3)
    expect(fetcher.mock.calls[0]?.[0]).toBe(`/api/recruiting/coding/trials/${exampleCodingIds.stockTrial}`)
  })

  it('fails with the status when the archive is refused', async () => {
    const client = createHttpRecruitingClient(vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({}, 403)))
    await expect(client.archiveChallenge(exampleCodingIds.stockChallenge)).rejects.toMatchObject({
      status: 403,
    })
  })
})

describe('coding mock', () => {
  it('creates and archives challenges like the server', async () => {
    const client = createMockRecruitingClient({ now: () => now })
    const created = await client.addChallenge(input)
    expect(await client.listChallenges()).toHaveLength(3)
    await client.archiveChallenge(created.id)
    expect((await client.listChallenges()).map((challenge) => challenge.id)).not.toContain(created.id)
    await expect(client.archiveChallenge(created.id)).rejects.toBeInstanceOf(ApiError)
    await expect(client.addChallenge({ ...input, checks: [] })).rejects.toMatchObject({ status: 400 })
  })

  it('reads attempts and answers 404 for an unknown trial', async () => {
    const client = createMockRecruitingClient({ now: () => now })
    expect((await client.getCodingTrial(exampleCodingIds.stockTrial)).attempts).toHaveLength(3)
    await expect(client.getCodingTrial(crypto.randomUUID())).rejects.toMatchObject({ status: 404 })
  })
})
