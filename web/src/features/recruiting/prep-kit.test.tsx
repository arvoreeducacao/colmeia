import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { ApiError } from '../../api/fetch-json.js'
import { createHttpRecruitingClient } from './api/client.js'
import { buildExamplePrepKit, exampleCodingIds } from './api/example-coding.js'
import { buildExampleData } from './api/example-data.js'
import { createMockRecruitingClient } from './api/mock.js'
import { prepKitSchema } from './api/schemas.js'
import { emptyLink, emptySection, formOf, linkKey, moveItem, sectionKey, validatePrep } from './prep-kit.js'
import { PrepKitLoading, PrepKitView } from './prep-kit-page.js'

const now = new Date(2026, 11, 15, 15, 0)
const active = buildExampleData(now).challenges.filter((challenge) => challenge.status === 'active')
const activeIds = new Set(active.map((challenge) => challenge.id))
const kit = buildExamplePrepKit()

describe('prep kit form rules', () => {
  it('round-trips the example kit', () => {
    const result = validatePrep(formOf(kit), activeIds)
    expect(result.kit).toEqual(kit)
  })

  it('checks the practice ranges only when the practice is on', () => {
    const form = { ...formOf(kit), minutes: '4', budgetUsd: '10,5' }
    expect(validatePrep(form, activeIds).errors).toMatchObject({ minutes: 'minutes', budgetUsd: 'budget' })
    expect(validatePrep({ ...form, minutes: '20.5' }, activeIds).errors?.minutes).toBe('minutes')
    expect(validatePrep({ ...form, minutes: '60', budgetUsd: '0,5' }, activeIds).kit?.practice).toMatchObject(
      {
        minutes: 60,
        budgetUsd: 0.5,
      },
    )
    const off = validatePrep({ ...form, enabled: false }, activeIds)
    expect(off.kit?.practice).toMatchObject({ enabled: false, minutes: 20, budgetUsd: 1 })
  })

  it('asks for an active practice challenge', () => {
    const form = { ...formOf(kit), challengeId: 'archived-id' }
    expect(validatePrep(form, activeIds).errors?.challengeId).toBe('challenge')
    expect(validatePrep({ ...form, enabled: false }, activeIds).kit?.practice.challengeId).toBeNull()
  })

  it('requires titles and http links', () => {
    const form = formOf(kit)
    const section = { ...emptySection(), links: [{ ...emptyLink(), title: 'Guia', url: 'ftp://x' }] }
    const result = validatePrep({ ...form, sections: [...form.sections, section] }, activeIds)
    expect(result.errors?.[sectionKey(2, 'title')]).toBe('required')
    expect(result.errors?.[linkKey(2, 0, 'url')]).toBe('url')
    expect(result.errors?.[linkKey(2, 0, 'title')]).toBeUndefined()
  })

  it('reorders sections', () => {
    expect(moveItem(['a', 'b', 'c'], 0, 1)).toEqual(['b', 'a', 'c'])
    expect(moveItem(['a', 'b', 'c'], 2, 1)).toEqual(['a', 'c', 'b'])
    expect(moveItem(['a', 'b'], 0, -1)).toEqual(['a', 'b'])
  })
})

describe('prep kit screen', () => {
  const render = (challenges = active) =>
    renderToStaticMarkup(
      <MemoryRouter>
        <PrepKitView kit={kit} challenges={challenges} onSave={async (next) => next} />
      </MemoryRouter>,
    )

  it('shows every block of the kit', () => {
    const html = render()
    expect(html).toContain('Como funciona a entrevista')
    expect(html).toContain('Seção 1')
    expect(html).toContain('Seção 2')
    expect(html).toContain('Guia rápido do agente')
    expect(html).toContain('Oferecer um treino')
    expect(html).toContain('Desafio do treino')
    expect(html).toContain('De 5 a 60.')
    expect(html).toContain('De 0,5 a 10.')
    expect(html).toContain('Salvar o kit')
  })

  it('keeps the first section from moving up and the last from moving down', () => {
    const html = render()
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*aria-label="Subir a seção 1"/)
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*aria-label="Descer a seção 2"/)
  })

  it('lets the team turn off what the candidate brings', () => {
    expect(render()).toContain('O que a pessoa pode trazer')
    const form = { ...formOf(kit), bring: { skills: false, claudeMd: true } }
    expect(validatePrep(form, activeIds).kit?.bring).toEqual({ skills: false, claudeMd: true })
  })

  it('asks to publish a challenge when none is active', () => {
    expect(render([])).toContain('Publique um desafio antes de oferecer o treino.')
  })

  it('has a loading state shaped like the form', () => {
    const html = renderToStaticMarkup(<PrepKitLoading />)
    expect(html).toContain('aria-busy="true"')
    expect(html).toContain('Treino antes da entrevista')
  })
})

describe('prep kit client', () => {
  it('reads and saves through /coding/prep', async () => {
    const fetcher = vi.fn(async () => new Response(JSON.stringify({ kit }), { status: 200 }))
    const client = createHttpRecruitingClient(fetcher as unknown as typeof fetch)
    expect(await client.getPrepKit()).toEqual(kit)
    await client.savePrepKit(kit)
    const calls = fetcher.mock.calls as unknown as [string, RequestInit][]
    expect(calls[0]?.[0]).toBe('/api/recruiting/coding/prep')
    expect(calls[1]?.[1]).toMatchObject({ method: 'PUT', body: JSON.stringify(kit) })
  })

  it('fills defaults for an empty kit', () => {
    expect(prepKitSchema.parse({})).toEqual({
      howWeWork: '',
      sections: [],
      practice: { enabled: false, challengeId: null, minutes: 20, budgetUsd: 1 },
      bring: { skills: true, claudeMd: true },
    })
  })

  it('refuses a practice challenge that is not active in the mock', async () => {
    const client = createMockRecruitingClient({ now: () => now })
    await client.archiveChallenge(exampleCodingIds.queueChallenge)
    const saved = await client.getPrepKit()
    await expect(client.savePrepKit(saved)).rejects.toMatchObject({ status: 422 })
    await expect(client.savePrepKit(saved)).rejects.toBeInstanceOf(ApiError)
    const off = { ...saved, practice: { ...saved.practice, enabled: false } }
    expect((await client.savePrepKit(off)).practice.enabled).toBe(false)
  })
})
