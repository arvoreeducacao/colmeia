import { describe, expect, it, vi } from 'vitest'
import { sha256Hex } from '../../accounts/caller-identity.js'
import { createTeamAveragesReader, TEAM_AVERAGES_PURPOSE, teamAveragesConfigOf } from './team-averages.js'

const credentials = async () => ({ accessKeyId: 'ASIAFICTIONAL', secretAccessKey: 'fictional' })
const average = (value: number, people = 6) => ({ average: value, people })
const scenario = {
  title: 'Escola que já tem plataforma',
  overall: average(7.2),
  criteria: [
    { question: 'Abriu bem?', ...average(7.1) },
    { question: 'Marcou o próximo passo?', ...average(4, 3) },
  ],
}
const config = { baseUrl: 'https://crm.fictional.example/api', accessHeaders: {} }

function readerWith(answers: (() => Response | Promise<Response>)[]) {
  let at = Date.UTC(2026, 11, 22, 12)
  const fetcher = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => {
    const answer = answers.shift()
    if (!answer) throw new Error('no more answers')
    return answer()
  })
  const read = createTeamAveragesReader(config, { fetcher, credentials, now: () => new Date(at) })
  return {
    read,
    fetcher,
    later: (minutes: number) => {
      at += minutes * 60_000
    },
  }
}

describe('team averages of the CRM', () => {
  it('signs who is asking, drops groups under 5 people and keeps the answer for a while', async () => {
    const { read, fetcher } = readerWith([
      () =>
        Response.json({
          scenarios: [scenario, { ...scenario, title: 'Pouca gente', overall: average(9, 4) }],
        }),
    ])
    const [first, second] = await Promise.all([read(), read()])
    expect(first).toEqual(second)
    expect(first).toEqual({
      available: true,
      scenarios: [{ ...scenario, criteria: [scenario.criteria[0]] }],
    })
    await read()
    expect(fetcher).toHaveBeenCalledTimes(1)
    const [url, init] = fetcher.mock.calls[0] ?? []
    expect(url).toBe('https://crm.fictional.example/api/internal/colmeia/training-averages')
    const headers = init?.headers as Record<string, string>
    expect(Object.keys(headers)).toEqual(['accept', 'x-colmeia-identity'])
    const signed = JSON.parse(decodeURIComponent(headers['x-colmeia-identity'] ?? ''))
    expect(signed.headers).toContainEqual({
      key: 'x-colmeia-body-sha256',
      value: sha256Hex(TEAM_AVERAGES_PURPOSE),
    })
  })

  it('never breaks the page: says unavailable, then keeps the last good answer', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const { read, later } = readerWith([
      () => new Response('', { status: 401 }),
      () => Response.json({ scenarios: [scenario] }),
      () => Response.json({ scenarios: 'broken' }),
    ])
    expect(await read()).toEqual({ available: false, scenarios: [] })
    later(2)
    expect((await read()).available).toBe(true)
    later(20)
    expect((await read()).scenarios).toHaveLength(1)
    expect(quiet).toHaveBeenCalledTimes(2)
    quiet.mockRestore()
  })

  it('is off with no CRM address and refuses one without https', () => {
    expect(teamAveragesConfigOf({})).toBeNull()
    expect(() => teamAveragesConfigOf({ CRM_COLMEIA_URL: 'http://crm.example' })).toThrow('https')
  })
})
