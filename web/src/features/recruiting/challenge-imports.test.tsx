import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { ChallengeImportError, createHttpRecruitingClient } from './api/client.js'
import { buildExampleData } from './api/example-data.js'
import { createMockRecruitingClient, mockCheckMs } from './api/mock.js'
import { type Challenge, challengesListSchema } from './api/schemas.js'
import {
  ChallengeImportsView,
  CheckLines,
  canCheck,
  canPublish,
  importFailure,
  pendingChallenges,
  precheckZip,
} from './challenge-imports.js'

const now = new Date(2026, 11, 15, 15, 0)
const data = buildExampleData(now)
const byTitle = (title: string) => data.challenges.find((challenge) => challenge.title === title) as Challenge
const ready = byTitle('Cache de capas')
const broken = byTitle('Agenda de visitas')
const checking = byTitle('Relatório de leitura')
const noop = () => {}

const view = (extra: Partial<Parameters<typeof ChallengeImportsView>[0]> = {}) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <ChallengeImportsView
        challenges={data.challenges}
        onFile={noop}
        onPublish={noop}
        onCheck={noop}
        {...extra}
      />
    </MemoryRouter>,
  )

describe('challenge import rules', () => {
  it('publishes only a draft that passed all three checks', () => {
    expect(canPublish(ready)).toBe(true)
    expect(canPublish(broken)).toBe(false)
    expect(canPublish(checking)).toBe(false)
    expect(canPublish({ ...ready, checkReport: null })).toBe(false)
    expect(canCheck(broken)).toBe(true)
    expect(canCheck({ ...ready, checkReport: null })).toBe(true)
    expect(canCheck(ready)).toBe(false)
    expect(pendingChallenges(data.challenges).map((challenge) => challenge.title)).toEqual([
      'Cache de capas',
      'Agenda de visitas',
      'Relatório de leitura',
    ])
  })

  it('stops a file that is not a zip or is too large before sending it', () => {
    expect(precheckZip({ name: 'desafio.ZIP', size: 1000 })).toBeNull()
    expect(precheckZip({ name: 'desafio.tar.gz', size: 1000 })).toBe('not_zip')
    expect(precheckZip({ name: 'desafio.zip', size: 21 * 1024 * 1024 })).toBe('too_large')
  })

  it('says each server error in a short sentence', () => {
    expect(importFailure(new ChallengeImportError('missing_brief', []))).toEqual({
      message: 'Falta o enunciado. Ponha um README.md ou challenge.md na raiz.',
      files: [],
    })
    expect(importFailure(new ChallengeImportError('unsafe_path', ['../x'])).files).toEqual(['../x'])
    for (const code of [
      'not_zip',
      'no_hidden_checks',
      'bad_manifest',
      'invalid',
      'too_large',
      'file_too_large',
    ] as const)
      expect(importFailure(new ChallengeImportError(code, [])).message).not.toBe(
        'Não deu certo. Tente de novo.',
      )
    expect(importFailure(new Error('x')).message).toBe('Não deu certo. Tente de novo.')
  })
})

describe('challenge import screen', () => {
  it('lists what waits to be published, with the three checks and one main action', () => {
    const html = view()
    expect(html).toContain('Importar de um .zip')
    expect(html).toContain('hidden-tests/')
    expect(html).toContain('Para publicar')
    expect(html).toContain('O gabarito passou nos 4 testes escondidos.')
    expect(html).toContain('O projeto inicial já passa em todos os testes.')
    expect(html).toContain('Conferindo num ambiente isolado.')
    expect(html.match(/data-publish=/g)).toHaveLength(1)
    expect(html).toContain('aria-label="Publicar Cache de capas"')
    expect(html).toContain('Conferir de novo Agenda de visitas')
    expect(html).not.toContain('Estoque de livros')
  })

  it('shows a check that never ran and the import error with its files', () => {
    expect(renderToStaticMarkup(<CheckLines challenge={{ ...ready, checkReport: null }} />)).toContain(
      'A conferência ainda não rodou.',
    )
    const html = view({ failure: { message: 'Um caminho sai da pasta do desafio.', files: ['../segredo'] } })
    expect(html).toContain('Um caminho sai da pasta do desafio.')
    expect(html).toContain('Arquivos: ../segredo')
  })

  it('hides the list when nothing waits', () => {
    const html = view({ challenges: data.challenges.filter((challenge) => challenge.status === 'active') })
    expect(html).toContain('Importar de um .zip')
    expect(html).not.toContain('Para publicar')
  })
})

describe('challenge import client', () => {
  it('sends the zip as is and reads the error code and files', async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        Response.json({ challenge: { ...checking }, ignored: ['.DS_Store'] }, { status: 201 }),
      )
      .mockResolvedValueOnce(Response.json({ error: 'unsafe_path', files: ['../x'] }, { status: 400 }))
      .mockResolvedValueOnce(new Response('', { status: 413 }))
      .mockResolvedValueOnce(Response.json({ challenge: ready }))
      .mockResolvedValueOnce(Response.json({ challenge: { ...ready, status: 'active' } }))
      .mockResolvedValueOnce(Response.json({ challenges: data.challenges }))
    const client = createHttpRecruitingClient(fetcher)
    const zip = new Blob([new Uint8Array([0x50, 0x4b, 3, 4])], { type: 'application/zip' })
    expect((await client.importChallenge(zip)).ignored).toEqual(['.DS_Store'])
    await expect(client.importChallenge(zip)).rejects.toMatchObject({ code: 'unsafe_path', files: ['../x'] })
    await expect(client.importChallenge(zip)).rejects.toMatchObject({ code: 'too_large' })
    await client.checkChallenge(ready.id)
    expect((await client.publishChallenge(ready.id)).status).toBe('active')
    expect(await client.listChallenges('all')).toHaveLength(data.challenges.length)
    const calls = fetcher.mock.calls.map(([url, init]) => [url, init?.method ?? 'GET'])
    expect(calls).toEqual([
      ['/api/recruiting/coding/challenges/import', 'POST'],
      ['/api/recruiting/coding/challenges/import', 'POST'],
      ['/api/recruiting/coding/challenges/import', 'POST'],
      [`/api/recruiting/coding/challenges/${ready.id}/check`, 'POST'],
      [`/api/recruiting/coding/challenges/${ready.id}/publish`, 'POST'],
      ['/api/recruiting/coding/challenges?status=all', 'GET'],
    ])
    const first = fetcher.mock.calls[0]?.[1]
    expect(first?.body).toBe(zip)
    expect((first?.headers ?? {}) as Record<string, string>).toMatchObject({
      'content-type': 'application/zip',
    })
  })

  it('reads challenges saved before the check existed', () => {
    const { checkReport: _, ...old } = ready
    expect(challengesListSchema.parse({ challenges: [old] }).challenges[0]?.checkReport).toBeNull()
  })

  it('follows the server rules in the example client', async () => {
    let clock = now.getTime()
    const client = createMockRecruitingClient({ now: () => new Date(clock) })
    await expect(client.publishChallenge(broken.id)).rejects.toMatchObject({ status: 409 })
    await expect(client.importChallenge(new File(['x'], 'notas.txt'))).rejects.toMatchObject({
      code: 'not_zip',
    })
    const { challenge } = await client.importChallenge(new File(['x'], 'fila-de-notas.zip'))
    expect(challenge).toMatchObject({ title: 'Fila de notas', status: 'checking' })
    expect((await client.listChallenges('all')).find((item) => item.id === challenge.id)?.status).toBe(
      'checking',
    )
    clock += mockCheckMs
    const settled = (await client.listChallenges('all')).find((item) => item.id === challenge.id) as Challenge
    expect(canPublish(settled)).toBe(true)
    expect((await client.publishChallenge(challenge.id)).status).toBe('active')
    expect((await client.listChallenges()).map((item) => item.id)).toContain(challenge.id)
    await expect(client.checkChallenge(broken.id)).resolves.toMatchObject({ status: 'checking' })
  })
})
