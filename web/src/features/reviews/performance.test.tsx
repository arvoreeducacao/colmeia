import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { examplePeopleIds } from '../../../../src/org/fixtures.js'
import { contentSchema, cycleInputSchema, starterModel } from '../../../../src/reviews/performance/model.js'
import { renderSignedIn } from '../../app/test-render.js'
import { fixtureSession } from '../../session/fixture-session.js'
import type { Session } from '../../session/session.js'
import { SessionProvider } from '../../session/session-context.js'
import { buildNav, navItems } from '../../shell/nav.js'
import { Sidebar } from '../../shell/sidebar.js'
import { addCriterion, changeCriterion, modelProblem, removeCriterion } from './cycle-criteria.js'
import { feature } from './feature.js'
import {
  calibrateReview,
  cycleDetailSchema,
  mineSchema,
  PerformanceRequestError,
  reviewSchema,
  saveReview,
  selfReviewSchema,
  signReview,
} from './performance-api.js'
import {
  asksOutside,
  CycleView,
  defaultReview,
  filterReviews,
  ReviewSlot,
  sortRows,
  stepState,
} from './performance-cycle-page.js'
import {
  CycleForm,
  CycleList,
  CyclesPage,
  emptyForm,
  formOf,
  formProblem,
  groupCycles,
  inputOf,
  pendingByCycle,
} from './performance-cycles-page.js'
import {
  exampleCycle,
  exampleCycles,
  exampleMine,
  exampleReview,
  exampleSelfReviews,
  performanceExamples,
} from './performance-example.js'
import { MyReviewCard } from './performance-mine-page.js'
import { NineBox } from './performance-parts.js'
import {
  aiWrote,
  draftWithoutEvidence,
  examplesAsked,
  firstMissingLevel,
  LevelMissing,
  missingLevels,
  ReviewPanel,
  requestError,
  startingContent,
} from './performance-review.js'
import { SelfReviewCard, sameAsDraft } from './performance-self.js'

const { openCycle, draftCycle, diegoReview, ninaReview, pedroReview } = performanceExamples
const today = '2026-12-16'

const inRouter = (node: React.ReactNode) =>
  renderToStaticMarkup(
    <SessionProvider session={fixtureSession}>
      <MemoryRouter>{node}</MemoryRouter>
    </SessionProvider>,
  )
const panel = (review = diegoReview) =>
  inRouter(<ReviewPanel review={review} today={today} onChanged={() => {}} />)

let calls: { path: string; init?: RequestInit }[] = []
const reply = (status: number, body: unknown) =>
  (async (path: string, init?: RequestInit) => {
    calls.push({ path, init })
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
  }) as unknown as typeof fetch

const asPerson = (key: string, roles: Session['roles'] = ['employee']): Session => ({
  ...fixtureSession,
  person: { ...fixtureSession.person, id: examplePeopleIds[key] ?? key },
  roles,
})

describe('performance review screens', () => {
  it('shows the cycles to the people team and my reviews to everyone', () => {
    expect(renderSignedIn('/reviews/cycles', fixtureSession, [feature])).toContain('href="/reviews/cycles"')
    expect(renderSignedIn('/me/reviews', fixtureSession, [feature])).toContain('href="/me/reviews"')
    const employee = renderSignedIn('/me/reviews', asPerson('nina'), [feature])
    expect(employee).not.toContain('href="/reviews/cycles"')
    expect(employee).toContain('href="/me/reviews"')
  })

  it('puts the team reviews in Meu time for every leader, also one in the people team', () => {
    const slotsOf = (session: Session) => navItems(buildNav([feature], session)).map((item) => item.slot)
    const nina = { ...asPerson('nina'), leads: true }
    expect(slotsOf(nina)).toContain('team_reviews')
    expect(slotsOf({ ...nina, leads: false })).not.toContain('team_reviews')
    expect(slotsOf(fixtureSession)).toEqual(expect.arrayContaining(['performance', 'team_reviews']))
    const entry = navItems(buildNav([feature], fixtureSession)).find((item) => item.slot === 'team_reviews')
    expect(entry).toMatchObject({ to: '/me/team/reviews', group: 'my_team', label: 'Avaliações' })
    const sidebar = renderToStaticMarkup(
      <MemoryRouter>
        <Sidebar
          id="nav"
          nav={buildNav([feature], nina)}
          mode="me"
          active={undefined}
          session={nina}
          onModeChange={() => undefined}
          onSignOut={() => undefined}
        />
      </MemoryRouter>,
    )
    expect(sidebar).toContain('Meu time')
    expect(sidebar).toContain('href="/me/team/reviews"')
  })

  it('shows the team cycles to a leader in the people team at Meu time', () => {
    expect(renderSignedIn('/me/team/reviews', fixtureSession, [feature])).not.toContain('Novo ciclo')
    expect(renderSignedIn('/reviews/cycles', fixtureSession, [feature])).toContain('Novo ciclo')
  })

  it('names the cycles after the leader team when the viewer is not in the people team', () => {
    const page = (session: Session) =>
      renderToStaticMarkup(
        <SessionProvider session={session}>
          <MemoryRouter>
            <CyclesPage />
          </MemoryRouter>
        </SessionProvider>,
      )
    const leader = page(asPerson('nina'))
    expect(leader).toContain('Avaliações do meu time')
    expect(leader).not.toContain('Novo ciclo')
    expect(page(fixtureSession)).toContain('Novo ciclo')
    expect(renderToStaticMarkup(<CycleList cycles={[]} leader />)).toContain('Nenhuma avaliação do seu time')
  })

  it('parses every example with the contract schemas', () => {
    for (const review of [diegoReview, ninaReview, pedroReview])
      expect(reviewSchema.parse(review)).toEqual(review)
    expect(cycleDetailSchema.parse(exampleCycle(openCycle.id, fixtureSession)).reviews).toHaveLength(4)
    expect(mineSchema.parse(exampleMine())).toHaveLength(1)
  })

  it('groups cycles as open, draft and closed, newest first', () => {
    expect(groupCycles(exampleCycles()).map((group) => group.status)).toEqual(['open', 'draft', 'closed'])
    const html = inRouter(<CycleList cycles={exampleCycles()} />)
    expect(html).toContain(`href="/reviews/cycles/${openCycle.id}"`)
    expect(html).toContain('assinar até 20 de dez · calibração em 22 de dez · conversas até 15 de jan')
  })

  it('shows on a team cycle how many reviews wait for the leader and opens the first one', () => {
    const [one, two] = exampleCycle(openCycle.id, fixtureSession).reviews
    const rows = [one, two].map((row, index) => ({
      cycleId: openCycle.id,
      row: { ...(row as NonNullable<typeof row>), id: index === 0 ? 'first' : 'second' },
    }))
    const pending = pendingByCycle(rows)
    expect(pending.get(openCycle.id)).toEqual({ count: 2, first: 'first' })
    const html = inRouter(
      <CycleList cycles={exampleCycles()} leader base="/me/team/reviews" toSign={pending} />,
    )
    expect(html).toContain('2 avaliações para assinar')
    expect(html).toContain(`href="/me/team/reviews/${openCycle.id}?review=first"`)
    expect(inRouter(<CycleList cycles={exampleCycles()} leader base="/me/team/reviews" />)).not.toContain(
      'para assinar',
    )
  })

  it('checks the cycle form like the server schema', () => {
    expect(formProblem(emptyForm)).toBe('Dê um nome ao ciclo.')
    expect(formProblem({ ...formOf(openCycle), signBy: '2026-12-23' })).toContain('Assinar vem antes')
    expect(formProblem({ ...formOf(openCycle), minTenureDays: '400' })).toContain('0 a 365')
    expect(formProblem(formOf(openCycle))).toBeNull()
    expect(cycleInputSchema.parse(inputOf(formOf(openCycle), starterModel)).model).toEqual(starterModel)
  })

  it('shows the starter criteria in the new cycle form as editable fields, with shared controls', () => {
    const html = inRouter(<CycleForm cycle={null} model={starterModel} />)
    expect(html).toContain('value="Resultado"')
    expect(html).toContain('value="Comunicação"')
    expect(html).toContain('Adicionar critério de desempenho')
    expect(html).toContain('Adicionar critério de cultura')
    expect(html).toContain('Criar ciclo')
    expect(html).not.toMatch(/type="date"/)
  })

  it('edits the cycle criteria within the limits the server accepts', () => {
    const added = addCriterion(starterModel, 'culture', 'Novo critério')
    expect(added.criteria).toHaveLength(5)
    expect(added.criteria[4]).toMatchObject({ key: 'novo_criterio', axis: 'culture', detail: '' })
    const renamed = changeCriterion(added, 'novo_criterio', { name: 'Cuidado com o aluno' })
    expect(renamed.criteria[4]?.name).toBe('Cuidado com o aluno')
    expect(modelProblem(renamed)).toBeNull()
    expect(cycleInputSchema.parse(inputOf(formOf(openCycle), renamed)).model).toEqual(renamed)
    expect(modelProblem(changeCriterion(renamed, 'result', { name: ' ' }))).toBe(
      'Dê um nome a cada critério.',
    )
    const noCulture = removeCriterion(
      removeCriterion(removeCriterion(renamed, 'collaboration'), 'communication'),
      'novo_criterio',
    )
    expect(modelProblem(noCulture)).toBe('Inclua pelo menos um critério de Cultura.')
    let full = starterModel
    for (let n = 0; n < 7; n += 1) full = addCriterion(full, 'performance', 'Novo critério')
    expect(full.criteria).toHaveLength(11)
    expect(modelProblem(full)).toBe('O ciclo tem de 2 a 10 critérios.')
  })

  it('lists reviews to sign first and leaves the excluded out of the cycle with the reason', () => {
    const cycle = exampleCycle(openCycle.id, fixtureSession)
    expect(asksOutside(cycle.reviews, 'someone-else')).toBe(true)
    expect(asksOutside(cycle.reviews, cycle.reviews[0]?.id ?? '')).toBe(false)
    expect(asksOutside(cycle.reviews, null)).toBe(false)
    expect(sortRows(cycle.reviews).map((row) => row.status)).toEqual([
      'to_sign',
      'drafting',
      'signed',
      'excluded',
    ])
    expect(defaultReview(cycle.reviews)).toBe(diegoReview.id)
    const html = inRouter(<CycleView cycle={cycle} today={today} onChanged={() => {}} />)
    expect(html).toContain('Fora do ciclo')
    expect(html).toContain('Entrou há pouco')
    expect(html).toContain('1 de 3 assinadas')
    expect(html).toContain('Fechar o ciclo')
  })

  it('finds a person in the cycle by name and filters by status', () => {
    const cycle = exampleCycle(openCycle.id, fixtureSession)
    const first = cycle.reviews.find((row) => row.status === 'to_sign')
    const name = first?.person?.name ?? ''
    expect(filterReviews(cycle.reviews, { query: name.slice(0, 3).toUpperCase(), status: null })).toContain(
      first,
    )
    const signed = filterReviews(cycle.reviews, { query: '', status: 'signed' })
    expect(signed.length).toBeGreaterThan(0)
    expect(signed.every((row) => row.status === 'signed')).toBe(true)
    expect(filterReviews(cycle.reviews, { query: 'zzzz', status: null })).toEqual([])
    const html = inRouter(<CycleView cycle={cycle} today={today} onChanged={() => {}} />)
    expect(html).toContain('Buscar pessoa')
    expect(html).toContain(`${cycle.reviews.length} pessoas`)
  })

  it('marks the steps of the cycle', () => {
    const steps = stepState(exampleCycle(openCycle.id, fixtureSession), today)
    expect(steps.map((step) => step.state)).toEqual(['now', 'todo', 'todo', 'todo'])
    const closed = exampleCycle('8e4a1c3d-2b5f-4d6a-8c9e-3f5a7c9e1b02', fixtureSession)
    expect(closed.status).toBe('closed')
    expect(stepState(closed, today).map((step) => step.state)).toEqual(['done', 'done', 'done', 'done'])
    const draft = exampleCycle(draftCycle.id, fixtureSession)
    const html = inRouter(<CycleView cycle={draft} today={today} onChanged={() => {}} />)
    expect(html).toContain('Abrir o ciclo')
    expect(html).toContain('O ciclo ainda é um rascunho')
  })

  it('starts from what the leader kept, else from the AI draft', () => {
    expect(startingContent(starterModel, diegoReview).criteria[3]?.level).toBe('meets')
    const fromDraft = startingContent(starterModel, { ...diegoReview, content: null })
    expect(fromDraft.criteria[3]?.level).toBe('above')
    expect(contentSchema.parse(fromDraft)).toEqual(fromDraft)
    expect(missingLevels({ ...fromDraft, criteria: [{ key: 'result', level: null, text: '' }] })).toBe(1)
  })

  it('lets the leader pick a level per criterion, shows what the AI suggested and the evidence', () => {
    const html = panel()
    expect(html).toContain('class="e-seg pf-levels"')
    expect(html).toContain('a IA sugeriu Supera')
    expect(html).toContain('Quero assumir a carteira de redes.')
    expect(html).toContain('Mais forte')
    expect(html).toContain('>Assinar<')
    expect(html).not.toContain('<input type="radio"')
  })

  it('shows a signed review read-only with the nine-box and the calibration for the people team', () => {
    const html = panel(ninaReview)
    expect(html).not.toContain('pf-levels')
    expect(html).toContain('Assinada por Lívia Moraes')
    expect(html).toContain('Fechar a avaliação')
    expect(html).toContain('aria-label="Desempenho atende, cultura atende, proposto pela liderança"')
    expect(html).toContain('aria-pressed="true"')
  })

  it('marks each field the AI wrote until the leader changes it', () => {
    const draft = { ...diegoReview, content: null }
    const content = startingContent(starterModel, draft)
    const untouched = new Set<string>()
    const ai = draft.suggestion
    expect(aiWrote(ai, content, untouched, 'strongest')).toBe(content.strongest !== '')
    expect(aiWrote(ai, content, new Set(['strongest']), 'strongest')).toBe(false)
    const key = content.criteria[3]?.key ?? ''
    expect(aiWrote(ai, content, untouched, `${key}:level`)).toBe(true)
    const changed = {
      ...content,
      criteria: content.criteria.map((criterion) =>
        criterion.key === key ? { ...criterion, level: 'meets' as const } : criterion,
      ),
    }
    expect(aiWrote(ai, changed, untouched, `${key}:level`)).toBe(false)
    const html = panel(draft)
    expect(html).toContain('Escrita pela IA')
    expect(html).toContain('pf-ai-field e-ai-draft"')
    expect(html).toContain('Nível sugerido pela IA')
  })

  it('asks the leader for examples where the AI found nothing and left the level empty', () => {
    const suggestion = diegoReview.suggestion
    if (!suggestion) throw new Error('missing draft')
    const [first, ...rest] = suggestion.criteria
    if (!first) throw new Error('missing criterion')
    const blank = { ...first, level: null, text: '', evidence: [] }
    const partial = {
      ...diegoReview,
      content: null,
      suggestion: { ...suggestion, criteria: [blank, ...rest] },
    }
    expect(examplesAsked(partial.suggestion, first.key)).toBe(true)
    expect(examplesAsked(partial.suggestion, rest[0]?.key ?? '')).toBe(false)
    expect(examplesAsked(null, first.key)).toBe(false)
    expect(draftWithoutEvidence(partial.suggestion)).toBe(false)
    const html = panel(partial)
    expect(html.match(/class="pf-ask-examples"/g)).toHaveLength(1)
    expect(html).toContain('A IA não achou registro deste critério no período, então o nível fica com você.')
    expect(panel({ ...partial, canEdit: false })).not.toContain('pf-ask-examples')
    const none = {
      ...partial,
      suggestion: {
        ...suggestion,
        criteria: suggestion.criteria.map((criterion) => ({
          ...criterion,
          level: null,
          text: '',
          evidence: [],
        })),
        strongest: '',
        toDevelop: '',
      },
    }
    expect(draftWithoutEvidence(none.suggestion)).toBe(true)
    const bare = panel(none)
    expect(bare.match(/class="pf-ask-examples"/g)).toHaveLength(1)
    expect(bare).toContain('A IA não achou conversas, feedbacks nem notas desta pessoa no período')
    expect(bare).not.toContain('pf-ai-field e-ai-draft"')
  })

  it('gives empty fields an example to follow and points at the first criterion without a level', () => {
    const suggestion = diegoReview.suggestion
    if (!suggestion) throw new Error('missing draft')
    const [first, ...rest] = suggestion.criteria
    if (!first) throw new Error('missing criterion')
    const content = { ...suggestion, criteria: [first, ...rest.map((c) => ({ ...c, level: null }))] }
    const keys = suggestion.criteria.map((criterion) => criterion.key)
    expect(firstMissingLevel(keys, content)).toBe(rest[0]?.key)
    expect(firstMissingLevel(keys, suggestion)).toBeNull()
    const html = panel()
    const name = diegoReview.person?.name.split(' ')[0]
    expect(html).toMatch(new RegExp(`placeholder="Um exemplo do que ${name} fez em [a-zà-ú ]+"`))
    const missing = renderToStaticMarkup(<LevelMissing />)
    expect(missing).toContain('class="e-field-error pf-level-missing" role="alert"')
    expect(missing).toContain('Escolha um nível.')
    expect(panel()).not.toMatch(/<button[^>]*disabled=""[^>]*>Assinar</)
  })

  it('shows the signed self review next to the leader draft, and says when it is still open', () => {
    const html = panel()
    expect(html).toContain('Na autoavaliação: Supera')
    expect(html).toContain('Acompanhei os dois SDRs novos nas primeiras ligações.')
    expect(html).toContain('Autoavaliação de')
    expect(html).toContain('Quero negociar com rede grande sem passar a ligação adiante.')
    expect(panel(ninaReview)).toContain('A autoavaliação ainda não foi assinada.')
    expect(panel(ninaReview)).not.toContain('Na autoavaliação')
  })

  it('lets the person review and sign the self review the AI drafted, field by field', () => {
    const [self] = exampleSelfReviews()
    if (!self) throw new Error('missing example')
    expect(selfReviewSchema.parse(self)).toEqual(self)
    const html = inRouter(<SelfReviewCard review={self} onChanged={() => {}} />)
    expect(html).toContain('Autoavaliação · Avaliação do 2º semestre')
    expect(html).toContain('Rascunho da IA')
    expect(html).toContain('Escrita pela IA')
    expect(html).toContain('pf-ai-field e-ai-draft is-owned')
    expect(html).toContain('Assinar a autoavaliação')
    const draft = self.suggestion
    if (!draft) throw new Error('missing draft')
    expect(sameAsDraft(startingContent(starterModel, self), draft)).toBe(false)
    expect(sameAsDraft(startingContent(starterModel, { ...self, content: null }), draft)).toBe(true)
    const signed = inRouter(
      <SelfReviewCard
        review={{ ...self, status: 'signed', canEdit: false, signedAt: '2026-12-15T13:00:00.000Z' }}
        onChanged={() => {}}
      />,
    )
    expect(signed).toContain('Você assinou em')
    expect(signed).not.toContain('Assinar a autoavaliação')
    expect(signed).not.toContain('Escrita pela IA')
  })

  it('tells the person when the AI found nothing of theirs and asks for examples per criterion', () => {
    const [self] = exampleSelfReviews()
    if (!self?.suggestion) throw new Error('missing example')
    const [first, ...rest] = self.suggestion.criteria
    if (!first) throw new Error('missing criterion')
    const blank = { ...first, level: null, text: '', evidence: [] }
    const partial = inRouter(
      <SelfReviewCard
        review={{ ...self, content: null, suggestion: { ...self.suggestion, criteria: [blank, ...rest] } }}
        onChanged={() => {}}
      />,
    )
    expect(partial).toContain('Conte um ou dois exemplos do que você fez.')
    expect(partial).toContain('Rascunho da IA')
    const none = inRouter(
      <SelfReviewCard
        review={{
          ...self,
          content: null,
          suggestion: {
            criteria: self.suggestion.criteria.map((criterion) => ({
              ...criterion,
              level: null,
              text: '',
              evidence: [],
            })),
            strongest: '',
            toDevelop: '',
          },
        }}
        onChanged={() => {}}
      />,
    )
    expect(none).toContain('A IA não achou conversas, feedbacks nem notas suas no período')
    expect(none).not.toContain('A IA escreveu este rascunho')
    expect(none).not.toContain('Rascunho da IA')
    expect(none).not.toContain('pf-ask-examples')
  })

  it('shows a review the AI is still drafting', () => {
    expect(panel(pedroReview)).toContain('A IA ainda está escrevendo o rascunho')
  })

  it('draws the nine-box read-only when nobody may calibrate, and tells the move', () => {
    const html = renderToStaticMarkup(
      <NineBox
        proposed={{ performance: 'meets', culture: 'meets' }}
        calibrated={{ performance: 'above', culture: 'meets' }}
      />,
    )
    expect(html).not.toContain('<button type="button" class="pf-cell')
    expect(html).toContain('role="img" aria-label="Desempenho supera, cultura atende, calibrado"')
    expect(html).toContain('Desempenho supera · cultura atende')
    expect(html).toContain('A liderança propôs Desempenho atende · cultura atende.')
  })

  it('shows the person their closed review without the nine-box', () => {
    const html = renderToStaticMarkup(<MyReviewCard review={exampleMine()[0] as never} />)
    expect(html).toContain('Avaliação do 1º semestre')
    expect(html).toContain('Supera')
    expect(html).not.toContain('Na calibração')
  })

  it('keeps the review away from the person and from people outside the line', () => {
    expect(() => exampleReview(diegoReview.id, asPerson('diego'))).toThrow()
    expect(() => exampleReview(diegoReview.id, asPerson('nina'))).toThrow()
    expect(exampleReview(diegoReview.id, asPerson('livia')).id).toBe(diegoReview.id)
    expect(exampleCycle(openCycle.id, asPerson('nina')).reviews).toHaveLength(0)
  })

  it('sends the content, the signature and the cell, and keeps the error code', async () => {
    calls = []
    const content = startingContent(starterModel, diegoReview)
    await saveReview(diegoReview.id, content, reply(200, diegoReview))
    expect(calls[0]?.init?.method).toBe('PUT')
    expect(JSON.parse(String(calls[0]?.init?.body))).toEqual(content)
    await signReview(diegoReview.id, reply(200, ninaReview))
    expect(calls[1]?.path).toBe(`/api/reviews/performance/${diegoReview.id}/sign`)
    await calibrateReview(ninaReview.id, { performance: 'above', culture: 'meets' }, reply(200, ninaReview))
    expect(JSON.parse(String(calls[2]?.init?.body))).toEqual({ performance: 'above', culture: 'meets' })
    const failed = await signReview(diegoReview.id, reply(400, { error: 'invalid_input' })).catch(
      (error) => error,
    )
    expect(failed).toEqual(new PerformanceRequestError(400, 'invalid_input'))
    expect(requestError(failed)).toBe('Dê um nível a cada critério antes de assinar.')
  })
})

describe('switching people in a cycle', () => {
  it('keeps the last person on screen, dimmed and inert, until the next one arrives', () => {
    const switching = inRouter(
      <ReviewSlot
        review={diegoReview}
        id="00000000-0000-4000-8000-000000000099"
        today={today}
        onChanged={() => {}}
      />,
    )
    expect(switching).toMatch(/^<div class="pf-switching" inert="" aria-busy="true">/)
    const arrived = inRouter(
      <ReviewSlot review={diegoReview} id={diegoReview.id} today={today} onChanged={() => {}} />,
    )
    expect(arrived).not.toContain('pf-switching')
    expect(arrived).toBe(panel())
  })
})
