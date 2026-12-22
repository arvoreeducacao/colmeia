import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { ApiError } from '../../api/fetch-json.js'
import { fixtureSession } from '../../session/fixture-session.js'
import { createHttpRecruitingClient } from './api/client.js'
import { exampleCodingIds, exampleRecording } from './api/example-coding.js'
import { buildExampleData, exampleIds } from './api/example-data.js'
import { createMockRecruitingClient } from './api/mock.js'
import { type Application, type CodingAttempt, type CodingPaste, codingAttemptSchema } from './api/schemas.js'
import { CodingAttemptsView, type CodingData } from './coding-page.js'
import { pasteLabel, pasteMarkers, pasteSeconds } from './coding-recording.js'

const now = new Date(2026, 11, 15, 15, 0)
const data = buildExampleData(now)
const livia = data.applications.find(
  (application) => application.id === exampleIds.liviaApplication,
) as Application
const attempts = data.codingAttempts[exampleCodingIds.stockTrial] as CodingAttempt[]
const failed = attempts[0] as CodingAttempt
const done = attempts[1] as CodingAttempt
const client = {
  reviewCodingAttempt: vi.fn(),
  decideCodingAttempt: vi.fn(),
  getCodingRecording: vi.fn(),
  generateCodingDefense: vi.fn(),
}

const render = (override: Partial<CodingData> = {}, initialAttempt?: string, withReview = true) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <CodingAttemptsView
        data={{ application: livia, attempts, ...override }}
        now={now}
        initialAttempt={initialAttempt}
        review={withReview ? { client, viewerId: fixtureSession.person.id } : undefined}
      />
    </MemoryRouter>,
  )

const paste = (change: Partial<CodingPaste['data']>, minutes = 5): CodingPaste => ({
  kind: 'paste',
  data: { source: 'editor', path: 'src/stock.ts', chars: 120, ...change },
  createdAt: new Date(Date.parse(done.startedAt) + minutes * 60_000).toISOString(),
})

describe('recording pastes', () => {
  it('places each paste at its distance from the start of the attempt', () => {
    expect(pasteSeconds(done.startedAt, paste({}, 18))).toBe(1080)
    expect(pasteSeconds(done.startedAt, paste({}, -1))).toBe(0)
    expect(pasteMarkers(done).map(([seconds]) => seconds)).toEqual([1080, 1440, 1740])
  })

  it('says where the text went and how long it was, never what it said', () => {
    expect(pasteLabel(paste({ chars: 386 }))).toBe('Colou 386 caracteres no editor, em src/stock.ts')
    expect(pasteLabel(paste({ path: null, chars: 1 }))).toBe('Colou 1 caractere no editor')
    expect(pasteLabel(paste({ source: 'terminal', path: null, chars: 64 }))).toBe(
      'Colou 64 caracteres no terminal',
    )
  })
})

describe('recording section', () => {
  it('shows the player only for an attempt that has a recording', () => {
    const html = render({}, exampleCodingIds.secondAttempt)
    expect(html).toContain('Gravação do terminal')
    expect(html).toContain('aria-busy="true"')
    expect(html).toContain('Carregando a gravação')
    expect(render({}, failed.id)).not.toContain('Gravação do terminal')
    expect(render({ attempts: [failed, { ...done, hasRecording: false }] }, done.id)).not.toContain(
      'Gravação do terminal',
    )
    expect(render({}, done.id, false)).not.toContain('Gravação do terminal')
  })

  it('lists the long pastes as buttons that seek the recording', () => {
    const html = render({}, done.id)
    expect(html).toContain('Colagens longas')
    expect(html).toContain(
      'aria-label="Ir para 18:00 na gravação: Colou 386 caracteres no editor, em src/stock.ts"',
    )
    expect(html).toContain('aria-label="Ir para 24:00 na gravação: Colou 64 caracteres no terminal"')
    expect(html.match(/class="[^"]*rc-recording-paste[ "]/g)).toHaveLength(3)
  })
})

describe('recording data', () => {
  it('parses attempts with and without the recording fields', () => {
    const parsed = codingAttemptSchema.parse({ ...done, hasRecording: undefined, pastes: undefined })
    expect(parsed.hasRecording).toBe(false)
    expect(parsed.pastes).toEqual([])
    expect(codingAttemptSchema.parse(done).pastes).toHaveLength(3)
    expect(() =>
      codingAttemptSchema.parse({
        ...done,
        pastes: [{ ...paste({}), data: { source: 'clipboard', chars: 3 } }],
      }),
    ).toThrow()
  })

  it('serves an asciicast v2 recording that ends when the attempt was sent', () => {
    const [header, ...events] = exampleRecording(done).trim().split('\n')
    expect(JSON.parse(header as string)).toMatchObject({ version: 2, width: 100, height: 24 })
    const last = JSON.parse(events.at(-1) as string)
    expect(last[0]).toBe((Date.parse(done.submittedAt as string) - Date.parse(done.startedAt)) / 1000)
    expect(events.every((line) => JSON.parse(line)[1] === 'o')).toBe(true)
  })

  it('returns the recording from the mock and 404 when the attempt has none', async () => {
    const mock = createMockRecruitingClient({ now: () => now })
    expect(await mock.getCodingRecording(exampleCodingIds.secondAttempt)).toContain('"version":2')
    await expect(mock.getCodingRecording(exampleCodingIds.firstAttempt)).rejects.toMatchObject({
      status: 404,
    })
    await expect(mock.getCodingRecording('00000000-0000-4000-8000-000000000999')).rejects.toBeInstanceOf(
      ApiError,
    )
  })

  it('asks the server for the asciicast and turns a missing one into a 404', async () => {
    const fetcher = vi.fn(async () => new Response('{"version":2}\n', { status: 200 }))
    const http = createHttpRecruitingClient(fetcher)
    const id = exampleCodingIds.secondAttempt
    expect(await http.getCodingRecording(id)).toBe('{"version":2}\n')
    const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe(`/api/recruiting/coding/sessions/${id}/recording?agent=main`)
    expect(new Headers(init.headers).get('accept')).toBe('application/x-asciicast')
    fetcher.mockResolvedValueOnce(new Response('', { status: 404 }))
    await expect(http.getCodingRecording(id)).rejects.toMatchObject({ status: 404 })
  })
})
