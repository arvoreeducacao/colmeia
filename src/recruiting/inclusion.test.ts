import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { openingDetailSchema, openingSetupSchema } from '../../web/src/features/recruiting/api/schemas.js'
import type { ModelCall } from '../agents/gateway.js'
import { people } from '../core/fixtures.js'
import { testDatabaseUrl } from '../db/test-database.js'
import { screeningAnswer } from './fixtures.js'
import { protectedTermsIn } from './inclusion.js'
import { candidate, createHarness, type Harness } from './test-harness.js'

describe('protected attributes in screening text', () => {
  it('finds them with or without accents', () => {
    expect(protectedTermsIn(['Está grávida e mora longe.'])).toEqual(['gravid'])
    expect(protectedTermsIn(['Tem IDADE avançada para a vaga.'])).toEqual(['idade'])
    expect(protectedTermsIn(['The candidate is married.'])).toEqual(['married'])
  })

  it('leaves skills and evidence alone', () => {
    expect(
      protectedTermsIn([
        'Mora no Rio e escreve bem.',
        'Mostra maturidade e graça ao lidar com um não.',
        'Propõe uma conversa curta na semana seguinte.',
      ]),
    ).toEqual([])
  })
})

describe.skipIf(!testDatabaseUrl)('inclusion guidance and the rejections review', () => {
  let h: Harness
  let openingId: string
  let slug: string

  const screeningPrompts = () =>
    h.gateway.calls.filter((call) => call.feature === 'recruiting.screening').map((call) => call.prompt)

  beforeAll(async () => {
    h = await createHarness()
    ;({ id: openingId, slug } = await h.openOpening())
  }, 30_000)

  afterAll(async () => {
    await h?.close()
  })

  it('lets only the people team write the guidance', async () => {
    const denied = await h.call(people.manager, 'PUT', '/guidance', {
      body: 'Valorize trajetórias diversas.',
    })
    expect(denied.status).toBe(403)

    const company = await h.call(people.peopleTeam, 'PUT', '/guidance', {
      body: 'Leia trajetórias fora do comum pelo que a pessoa fez, não pelo nome da empresa.',
    })
    expect(company.status).toBe(200)
    expect(company.body.company).toMatchObject({
      body: 'Leia trajetórias fora do comum pelo que a pessoa fez, não pelo nome da empresa.',
      updatedBy: { id: people.peopleTeam, name: 'Thaliny' },
    })

    const deniedOpening = await h.call(people.manager, 'PUT', `/openings/${openingId}/guidance`, {
      body: 'x',
    })
    expect(deniedOpening.status).toBe(403)

    const opening = await h.call(people.peopleTeam, 'PUT', `/openings/${openingId}/guidance`, {
      body: 'Experiência com atendimento em escola conta tanto quanto vendas.',
    })
    expect(opening.status).toBe(200)

    const setup = openingSetupSchema.parse(
      (await h.call(people.manager, 'GET', `/openings/${openingId}/setup`)).body,
    )
    expect(JSON.stringify(setup)).toContain('Orientação de diversidade do time de Gente')

    const read = await h.call(people.manager, 'GET', `/openings/${openingId}/guidance`)
    expect(read.status).toBe(200)
    expect(read.body.company.body).toContain('trajetórias fora do comum')
    expect(read.body.opening.body).toContain('atendimento em escola')
  })

  it('gives the guidance to the screening as context', async () => {
    await h.apply(slug, candidate('Lia Prado', 'lia@example.org'))
    await h.recruiting.screening.screenPending()
    const prompt = screeningPrompts().at(-1) as string
    expect(prompt).toContain('Inclusion guidance from the people team')
    expect(prompt).toContain('trajetórias fora do comum')
    expect(prompt).toContain('atendimento em escola')
  })

  it('asks again when the screening cites a protected attribute', async () => {
    const before = screeningPrompts().length
    h.gateway.answer('recruiting.screening', (call: ModelCall<unknown>) => {
      const answer = screeningAnswer(call)
      return call.prompt.includes('Evaluate again')
        ? answer
        : { ...answer, summary: 'Escreve bem, mas é casada e tem filhos.' }
    })
    await h.apply(slug, candidate('Caio Reis', 'caio@example.org'))
    await h.recruiting.screening.screenPending()
    expect(screeningPrompts().length - before).toBe(2)
    const id = await h.applicationIdOf('caio@example.org')
    const application = await h.recruiting.store.getApplication(id)
    expect(application?.stage).not.toBe('screening')
    expect(application?.screening?.summary).toBe('Escreve bem e já atendeu clientes por WhatsApp.')
  })

  it('leaves the decision to the people team when the citation stays', async () => {
    h.gateway.answer('recruiting.screening', (call: ModelCall<unknown>) => ({
      ...screeningAnswer(call),
      profile: { passed: false, reasons: ['Pela idade, não combina com o time.'] },
    }))
    await h.apply(slug, candidate('Rui Melo', 'rui@example.org'))
    await h.recruiting.screening.screenPending()
    const id = await h.applicationIdOf('rui@example.org')
    const application = await h.recruiting.store.getApplication(id)
    expect(application).toMatchObject({ status: 'active', stage: 'screening', rejectedAt: null })
    expect(application?.screenedAt).not.toBeNull()
    const record = await h.call(people.peopleTeam, 'GET', `/applications/${id}/record`)
    expect(record.body.events.at(-1).summary).toContain('O time de Gente decide')

    expect(
      openingDetailSchema
        .parse((await h.call(people.manager, 'GET', `/openings/${openingId}`)).body)
        .decisions.some((decision) => decision.title.startsWith('Decidir a triagem')),
    ).toBe(false)
    const detail = openingDetailSchema.parse(
      (await h.call(people.peopleTeam, 'GET', `/openings/${openingId}`)).body,
    )
    const decision = detail.decisions.find((d) => d.title === 'Decidir a triagem de Rui')
    expect(decision?.options.map((option) => option.id)).toEqual(['advance', 'reject'])
    const decided = await h.call(people.peopleTeam, 'POST', `/decisions/${decision?.id}`, {
      optionId: 'advance',
    })
    expect(decided.status).toBeLessThan(300)
    const moved = await h.recruiting.store.getApplication(id)
    expect(moved?.stage).not.toBe('screening')
    expect(moved?.status).toBe('active')
  })

  it('shows the rejections of an opening side by side to the people team', async () => {
    h.gateway.answer('recruiting.screening', screeningAnswer)
    await h.apply(slug, candidate('Ivo Sá', 'ivo@example.org', { resumeText: 'Atendente, mora em Manaus.' }))
    await h.recruiting.screening.screenPending()

    expect((await h.call(people.manager, 'GET', `/openings/${openingId}/rejections`)).status).toBe(403)

    const review = await h.call(people.peopleTeam, 'GET', `/openings/${openingId}/rejections`)
    expect(review.status).toBe(200)
    expect(review.body.rejections).toHaveLength(1)
    expect(review.body.rejections[0]).toMatchObject({
      candidate: { name: 'Ivo Sá' },
      stage: 'screening',
      byAgent: true,
      by: null,
      citesProtected: false,
    })
    expect(review.body.byStage).toEqual([{ stage: 'screening', byAgent: 1, byPerson: 0 }])
  })

  it('removes the guidance when the people team clears it', async () => {
    await h.call(people.peopleTeam, 'PUT', '/guidance', { body: '  ' })
    expect((await h.call(people.analyst, 'GET', '/guidance')).body).toEqual({ company: null })
  })
})
