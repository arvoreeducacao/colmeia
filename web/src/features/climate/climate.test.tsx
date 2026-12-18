import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { examplePeopleIds, exampleTeamIds } from '../../../../src/org/fixtures.js'
import { starterQuestions, surveyInputSchema } from '../../../../src/pulse/model.js'
import { renderSignedIn } from '../../app/test-render.js'
import { fixtureSession } from '../../session/fixture-session.js'
import type { Session } from '../../session/session.js'
import { SessionProvider } from '../../session/session-context.js'
import { buildNav, navItems } from '../../shell/nav.js'
import {
  ClimateRequestError,
  coveredTeams,
  createSurvey,
  deleteSurvey,
  modelSchema,
  openSurvey,
  proposeSurvey,
  type ResultGroup,
  resultsSchema,
  surveyDetailSchema,
  surveySummarySchema,
  teamOptions,
  toggleTeam,
} from './climate-api.js'
import {
  climateExamples,
  exampleChart,
  exampleModel,
  exampleProposal,
  exampleResults,
  exampleSurvey,
  exampleSurveys,
} from './climate-example.js'
import {
  audienceLabel,
  firstTab,
  groupSurveys,
  listDate,
  listPeriod,
  SurveyList,
  shareOf,
  situationOf,
} from './climate-list-page.js'
import {
  AgentPlan,
  closedEarly,
  Participation,
  participationRows,
  planSteps,
  statusParts,
} from './climate-progress.js'
import {
  enpsOf,
  favorableOf,
  orderGroups,
  SurveyResultsView,
  splitOf,
  topicSections,
} from './climate-results.js'
import { actionError, audienceNames, closedLine, closeText, SurveyView } from './climate-survey-page.js'
import {
  addQuestion,
  audienceSize,
  groupsOfQuestions,
  questionsOf,
  removeQuestion,
  replaceQuestion,
  resultSplit,
  roomFor,
  stateOfProposal,
  stateOfSurvey,
  surveyInputOf,
  topicOfRequest,
  type WizardState,
  wizardProblem,
} from './climate-wizard.js'
import { ClimateWizard, suggestionsFor, type WizardInit } from './climate-wizard-page.js'
import { feature } from './feature.js'

const asPerson = (key: string, roles: Session['roles'] = ['employee']): Session => ({
  ...fixtureSession,
  person: { ...fixtureSession.person, id: examplePeopleIds[key] ?? key },
  roles,
})

const admin = asPerson('joana', ['employee', 'admin'])
const leader = asPerson('jorge')
const employee = asPerson('nina')
const teams = teamOptions(exampleChart().areas)
const { openSurvey: open, openPulse, draftPulse, closedPulse, closedSurvey } = climateExamples
const summaryOf = (example: typeof open) => ({ ...example.summary, closedAt: example.closedAt })

let calls: { path: string; init?: RequestInit }[] = []
const reply = (status: number, body: unknown) =>
  (async (path: string, init?: RequestInit) => {
    calls.push({ path, init })
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
  }) as unknown as typeof fetch

const render = (node: React.ReactNode, session: Session = fixtureSession, path = '/') =>
  renderToStaticMarkup(
    <SessionProvider session={session}>
      <MemoryRouter initialEntries={[path]}>{node}</MemoryRouter>
    </SessionProvider>,
  )

const group = (key: string, parentId: string | null, favorable: number[]): ResultGroup => ({
  key,
  team: key === 'company' ? null : { id: key, name: key.toUpperCase(), parentId },
  invited: 10,
  answered: 8,
  participation: 80,
  questions: favorable.map((share, index) => ({
    key: `q${index}`,
    kind: 'scale',
    text: `Pergunta ${index}`,
    topic: index === 0 ? 'Time' : 'Liderança',
    answered: 8,
    stats: { mean: 4, favorable: share, unfavorable: 10, score: null, distribution: {} },
  })),
  themes: null,
})

describe('climate screens', () => {
  it('shows the climate entry to whoever manages surveys and a team entry to whoever leads someone', () => {
    const slotsOf = (session: Session) => navItems(buildNav([feature], session)).map((item) => item.slot)
    expect(slotsOf(fixtureSession)).toContain('climate')
    expect(slotsOf(admin)).toContain('climate')
    expect(slotsOf({ ...fixtureSession, leads: false })).not.toContain('team_climate')
    expect(slotsOf(fixtureSession)).toContain('team_climate')
    expect(slotsOf(leader)).toEqual(['team_climate'])
    expect(slotsOf({ ...leader, leads: false })).toEqual([])
    expect(renderSignedIn('/climate', fixtureSession, [feature])).toContain('href="/climate"')
  })

  it('writes the year on list dates only when it is not this year', () => {
    expect(listDate('2026-06-12', 2026)).toBe('12 de jun')
    expect(listDate('2027-01-18', 2026)).toBe('18 de jan de 2027')
    expect(listPeriod('2027-01-18', '2027-01-22', 2026)).toBe('18 de jan a 22 de jan de 2027')
    expect(listPeriod('2026-12-28', '2027-01-08', 2026)).toBe('28 de dez de 2026 a 8 de jan de 2027')
  })

  it('parses every example with the contract schemas', () => {
    for (const survey of exampleSurveys(fixtureSession))
      expect(surveySummarySchema.parse(survey).id).toBe(survey.id)
    expect(surveyDetailSchema.parse(exampleSurvey(draftPulse.summary.id, fixtureSession)).canOpen).toBe(true)
    expect(
      resultsSchema.parse(exampleResults(closedSurvey.summary.id, fixtureSession)).groups.length,
    ).toBeGreaterThan(3)
    expect(modelSchema.parse(exampleModel('pulse')).questions).toHaveLength(3)
    expect(teams.map((team) => team.name)).toContain('Tecnologia')
  })

  it('keeps drafts from leaders, results from admin and employees, and named answers from leaders', () => {
    expect(exampleSurveys(leader).some((survey) => survey.status === 'draft')).toBe(false)
    expect(exampleSurveys(employee)).toEqual([])
    expect(() => exampleSurvey(draftPulse.summary.id, leader)).toThrow()
    expect(() => exampleResults(closedSurvey.summary.id, admin)).toThrow()
    const led = exampleResults(closedSurvey.summary.id, leader)
    expect(led.identified).toBeNull()
    expect(led.groups.map((item) => item.key)).not.toContain(exampleTeamIds.technology)
    expect(led.groups.map((item) => item.key)).toContain(exampleTeamIds.sales)
  })

  it('groups surveys as open, drafts and closed, the newest closed first', () => {
    const grouped = groupSurveys([
      summaryOf(closedSurvey),
      summaryOf(draftPulse),
      summaryOf(closedPulse),
      summaryOf(open),
    ])
    expect(grouped.map((item) => item.status)).toEqual(['open', 'draft', 'closed'])
    expect(grouped[2]?.surveys.map((survey) => survey.id)).toEqual([
      closedPulse.summary.id,
      closedSurvey.summary.id,
    ])
    expect(shareOf(34, 52)).toBe(65)
    expect(shareOf(0, 0)).toBe(0)
    expect(audienceLabel(null)).toBe('Empresa toda')
    expect(audienceLabel(['a', 'b'])).toBe('2 áreas')
  })

  it('lists the surveys in a table by situation, with an empty row that says what comes next', () => {
    const surveys = exampleSurveys(fixtureSession)
    expect(firstTab(surveys)).toBe('open')
    expect(firstTab(surveys.filter((survey) => survey.status !== 'open'))).toBe('closed')
    const html = render(<SurveyList surveys={surveys} />)
    expect(html).toContain('34 de 52 · 65%')
    expect(html).toContain('7 de dez a 18 de dez')
    expect(html).toContain('Aberta até 18 de dez')
    expect(html).toContain(`href="/climate/surveys/${open.summary.id}"`)
    expect(html).toContain('Rascunhos')
    expect(html).not.toContain('Pulso de setembro')
    expect(situationOf(summaryOf(closedPulse))).toBe('Fechada em 19 de set')
    expect(situationOf(summaryOf(draftPulse))).toMatch(/^Abre em /)
    const leaderEmpty = render(<SurveyList surveys={[]} leader />)
    expect(leaderEmpty).toContain('Nenhuma pesquisa para o seu time.')
    expect(leaderEmpty).not.toContain('Rascunhos')
    expect(leaderEmpty).toContain('<th')
    const empty = render(
      <SurveyList surveys={[]} action={<a href="/climate/surveys/new">Nova pesquisa</a>} />,
    )
    expect(empty).toContain('Nenhuma pesquisa de clima ainda.')
    expect(empty).toContain('Nova pesquisa')
  })

  it('turns the proposal into themes with the open questions last, and checks it like the server schema', () => {
    const state = stateOfProposal(
      'Clima do semestre',
      exampleProposal({ kind: null, objective: 'Clima do semestre' }),
    )
    expect(state.kind).toBe('survey')
    expect(state.kindReason).not.toBeNull()
    expect(state.groups.at(-1)?.topic).toBeNull()
    expect(questionsOf(state.groups).at(-1)?.kind).toBe('open')
    expect(wizardProblem(state, 40, 5)).toBeNull()
    expect(surveyInputSchema.parse(surveyInputOf(state)).questions).toHaveLength(
      starterQuestions.survey.length,
    )
    expect(surveyInputOf({ ...state, teamIds: ['x'] }).teamIds).toBeNull()
    expect(surveyInputOf({ ...state, everyone: false, teamIds: ['x'] }).teamIds).toEqual(['x'])
    expect(wizardProblem({ ...state, name: 'Oi' }, 40, 5)).toBe('name')
    expect(wizardProblem({ ...state, closesOn: '2026-12-01' }, 40, 5)).toBe('dates')
    expect(wizardProblem({ ...state, everyone: false }, 40, 5)).toBe('teams')
    expect(wizardProblem(state, 4, 5)).toBe('audience')
    const chosen = stateOfProposal('', exampleProposal({ kind: 'pulse', objective: null }))
    expect(chosen.kindReason).toBeNull()
    expect(roomFor(chosen)).toBe(5 - questionsOf(chosen.groups).length)
  })

  it('adds, swaps and removes questions inside their themes', () => {
    const groups = groupsOfQuestions([
      { key: 'a', kind: 'scale', topic: 'Time', text: 'A' },
      { key: 'b', kind: 'open', topic: null, text: 'B' },
    ])
    expect(groups.map((group) => group.topic)).toEqual(['Time', null])
    const added = addQuestion(groups, { key: 'c', kind: 'scale', topic: 'time', text: 'C' })
    expect(added[0]?.questions.map((question) => question.key)).toEqual(['a', 'c'])
    expect(added[0]?.questions[1]?.topic).toBe('Time')
    const fresh = addQuestion(groups, { key: 'd', kind: 'scale', topic: 'Remoto', text: 'D' })
    expect(fresh.map((group) => group.topic)).toEqual(['Time', 'Remoto', null])
    const swapped = replaceQuestion(groups, 'a', { key: 'z', kind: 'scale', topic: null, text: 'Nova' })
    expect(swapped[0]?.questions[0]).toEqual({ key: 'a', kind: 'scale', topic: 'Time', text: 'Nova' })
    expect(removeQuestion(groups, 'a').map((group) => group.topic)).toEqual([null])
    expect(topicOfRequest('  trabalho   remoto ')).toBe('Trabalho remoto')
  })

  it('counts who answers and keeps groups under five only in the total', () => {
    const state = { everyone: false, teamIds: teams.slice(0, 2).map((team) => team.id) }
    const size = audienceSize(state, teams, 99)
    expect(size).toBe((teams[0]?.headcount ?? 0) + (teams[1]?.headcount ?? 0))
    expect(audienceSize({ everyone: true, teamIds: [] }, teams, 99)).toBe(99)
    const split = resultSplit({ everyone: true, teamIds: [] }, teams, 5)
    expect(split.every((group) => teams.find((team) => team.id === group.id)?.depth === 0)).toBe(true)
    expect(split.filter((group) => group.small).every((group) => group.headcount < 5)).toBe(true)
  })

  it('takes the areas below a chosen area along, and drops them from the list', () => {
    const sales = exampleTeamIds.sales as string
    const renewals = exampleTeamIds.renewals as string
    const engineering = exampleTeamIds.engineering as string
    expect([...coveredTeams(teams, [sales])].sort()).toEqual(
      [exampleTeamIds['new-business'], renewals].sort(),
    )
    expect(toggleTeam(teams, [renewals, engineering], sales, true)).toEqual([engineering, sales])
    expect(toggleTeam(teams, [sales, engineering], sales, false)).toEqual([engineering])
    expect(teams.find((team) => team.id === renewals)?.parentId).toBe(sales)
  })

  it('opens on the goal with suggestions and reopens a draft on the review with the Slack preview', () => {
    const org = { teams, headcount: 40 }
    const suggestions = suggestionsFor(exampleSurveys(admin), '2026-12-16')
    expect(suggestions[0]?.label).toBe('Pesquisa do 2º semestre')
    const start: WizardInit = {
      step: 'goal',
      state: null,
      surveyId: null,
      objective: '',
      work: { kind: 'idle' },
    }
    const html = render(<ClimateWizard init={start} org={org} today="2026-12-16" suggestions={suggestions} />)
    expect(html).toContain('O que você quer entender?')
    expect(html).toContain('Pesquisa do 2º semestre')
    expect(html).toContain('Continuar para as perguntas')
    expect(html).not.toContain('Voltar')
    expect(html).not.toContain('type="checkbox"')
    expect(html).not.toContain('type="radio"')
    expect(html).not.toMatch(/<select(?![^>]*aria-hidden="true")/)
    const draft = exampleSurvey(draftPulse.summary.id, fixtureSession)
    const state: WizardState = { ...stateOfSurvey(draft), opensOn: '2027-01-04', closesOn: '2027-01-08' }
    const review = render(
      <ClimateWizard
        init={{
          step: 'review',
          state,
          surveyId: draft.id,
          objective: '',
          work: { kind: 'idle' },
        }}
        org={org}
        today="2026-12-16"
        suggestions={suggestions}
      />,
    )
    expect(review).toContain('Agendar para')
    expect(review).toContain('Como a conversa começa')
    expect(review).toContain('Oi, Marina!')
    expect(review).toContain('Para começar: como você está no trabalho nestas últimas semanas?')
    expect(review).toContain('A IA segue a conversa até cobrir as 4 perguntas')
    expect(review).toContain('em 3 temas, numa conversa.')
    expect(review).toContain('Mudar')
    expect(review).toContain('aria-current="step"')
  })

  it('opens who answers with the AI suggestion and its reason, and writes the dates out', () => {
    const org = { teams, headcount: 40 }
    const state = stateOfProposal(
      'Clima do semestre',
      exampleProposal({ kind: null, objective: 'Clima do semestre' }),
    )
    const html = render(
      <ClimateWizard
        init={{ step: 'audience', state, surveyId: null, objective: '', work: { kind: 'idle' } }}
        org={org}
        today="2026-12-16"
        suggestions={[]}
      />,
    )
    expect(html).toContain('Sugeriu a empresa toda: a pesquisa é sobre liderança e time.')
    expect(html).toContain('value="qui., 17 de dezembro"')
    expect(html).not.toContain('Áreas que respondem')
    expect(html).not.toContain('e-radio-mark')
    const some = {
      ...state,
      everyone: false,
      teamIds: [teams[0]?.id ?? ''],
      audienceReason: 'o objetivo fala desse time',
    }
    const chosen = render(
      <ClimateWizard
        init={{ step: 'audience', state: some, surveyId: null, objective: '', work: { kind: 'idle' } }}
        org={org}
        today="2026-12-16"
        suggestions={[]}
      />,
    )
    expect(chosen).toContain(`Sugeriu ${teams[0]?.name}: o objetivo fala desse time.`)
    expect(chosen).toContain('Áreas que respondem')
  })

  it('shows a draft with its questions and the actions only to whoever manages it', () => {
    const draft = exampleSurvey(draftPulse.summary.id, fixtureSession)
    const html = render(<SurveyView survey={draft} teams={teams} onChanged={() => undefined} />)
    expect(html).toContain('Abrir a pesquisa')
    expect(html).toContain('Vendas, Operações')
    expect(html).toContain(draftPulse.questions[0]?.text ?? '')
    expect(html).not.toContain('responderam')
    const openDetail = exampleSurvey(open.summary.id, leader)
    const leaderView = render(
      <SurveyView survey={openDetail} teams={[]} onChanged={() => undefined} />,
      leader,
    )
    expect(leaderView).not.toContain('Fechar agora')
    expect(leaderView).toContain('Clima do meu time')
    expect(leaderView).toContain('34 de 52</b><span>responderam')
    expect(leaderView).toContain('O que a IA faz')
    expect(leaderView).toContain('parcial, a pesquisa fica aberta até 18 de dezembro de 2026')
    expect(audienceNames(null, teams)).toBe('Empresa toda')
    expect(audienceNames(['unknown'], teams)).toBe('1 área')
    expect(statusParts(openDetail).map((part) => part.label)).toEqual([
      '34 responderam',
      '4 começaram e não terminaram',
      '13 ainda não começaram',
      '1 sem Slack',
    ])
    expect(actionError(new ClimateRequestError(422, 'audience_too_small'))).toContain('menos de 5 pessoas')
  })

  it('says what closing now costs before the people team closes a survey', () => {
    const pulse = exampleSurvey(openPulse.summary.id, fixtureSession)
    expect(closeText(pulse)).toBe(
      '6 pessoas ainda não terminaram e não vão mais conseguir responder. Com 1 resposta, nenhum resultado aparece: o mínimo é 5. A pesquisa não abre de novo.',
    )
    expect(closeText(exampleSurvey(open.summary.id, fixtureSession))).toBe(
      '17 pessoas ainda não terminaram e não vão mais conseguir responder. A pesquisa não abre de novo.',
    )
    const early = { status: 'closed' as const, closesOn: '2026-12-21', closedAt: '2026-12-17T16:26:00.000Z' }
    expect(closedEarly(early)).toBe(4)
    expect(closedLine(early)).toBe('em 17 de dez, antes do prazo')
    const onTime = { ...early, closedAt: '2026-12-22T09:00:00.000Z' }
    expect(closedEarly(onTime)).toBeNull()
    expect(closedLine(onTime)).toBe('em 22 de dez')
    expect(closedLine({ ...early, status: 'open' as const, closedAt: null })).toBeNull()
  })

  it('shows participation per group of five invited or more, and what each group still needs', () => {
    const results = exampleResults(openPulse.summary.id, fixtureSession)
    expect(results.groups).toEqual([])
    expect(results.participation.map((item) => item.key)).toEqual(['company', exampleTeamIds.technology])
    expect(participationRows(results)).toEqual([
      expect.objectContaining({ key: exampleTeamIds.technology, depth: 0, state: 'missing', missing: 4 }),
    ])
    const survey = exampleSurvey(openPulse.summary.id, fixtureSession)
    const html = render(<Participation survey={survey} results={results} />)
    expect(html).toContain('1 de 7</b><span>responderam')
    expect(html).toContain('Um grupo só mostra resultado com pelo menos 5 respostas')
    expect(html).toContain('Tecnologia')
    expect(html).toContain('Faltam 4 respostas')
    expect(html).not.toContain('Empresa toda')
    const closed = participationRows({ ...results, survey: { ...results.survey, status: 'closed' } })
    expect(closed[0]?.state).toBe('none')
    const big = participationRows(exampleResults(open.summary.id, fixtureSession))
    expect(big[0]).toMatchObject({ key: 'company', state: 'shown', depth: 0 })
    expect(big.some((row) => row.state === 'left_out')).toBe(true)
  })

  it('lists what the AI did and will do, with the reminder days and the closing day', () => {
    const survey = exampleSurvey(openPulse.summary.id, fixtureSession)
    const steps = planSteps(survey, null, '2026-12-17')
    expect(steps.map((step) => [step.state, step.text, step.day])).toEqual([
      ['done', 'Convidou 7 pessoas no Slack', '2026-12-16'],
      ['next', 'Lembra 5 pessoas que ainda não começaram', '2026-12-19'],
      ['next', 'Fecha a pesquisa', '2026-12-22'],
    ])
    expect(steps.at(-1)?.notes).toEqual([
      'A resposta pela metade entra sem o nome.',
      'Resume as respostas escritas em temas, nos grupos com 5 ou mais.',
      'Manda o resultado para Marta Quintela no Slack.',
    ])
    const big = planSteps(exampleSurvey(open.summary.id, fixtureSession), null, '2026-12-17')
    expect(big.map((step) => step.text)).toContain('Não achou 1 pessoa no Slack')
    expect(big.map((step) => step.text)).toContain('Lembrou 9 pessoas que não tinham começado')
    const html = render(<AgentPlan survey={survey} results={null} today="2026-12-19" />)
    expect(html).toContain('O que a IA faz')
    expect(html).toContain('hoje')
    const closed = exampleSurvey(closedPulse.summary.id, fixtureSession)
    const closedSteps = planSteps(
      closed,
      exampleResults(closedPulse.summary.id, fixtureSession),
      '2026-12-17',
    )
    expect(closedSteps.map((step) => step.text)).toEqual([
      'Convidou 47 pessoas no Slack',
      'Não achou 2 pessoas no Slack',
      'Fechou a pesquisa no prazo',
      'Resumiu as respostas escritas em temas',
    ])
    const early = { ...closed, closedAt: '2026-09-16T15:00:00.000Z' }
    expect(planSteps(early, null, '2026-12-17').map((step) => step.text)).toEqual([
      'Convidou 47 pessoas no Slack',
      'Não achou 2 pessoas no Slack',
    ])
  })

  it('orders groups as a tree and sums them up', () => {
    const groups = [
      group('b', 'a', [80]),
      group('company', null, [60, 70]),
      group('a', null, [50]),
      group('c', 'gone', [40]),
    ]
    expect(orderGroups(groups).map((item) => [item.group.key, item.depth])).toEqual([
      ['company', 0],
      ['a', 1],
      ['b', 2],
      ['c', 1],
    ])
    expect(favorableOf(groups[1] as ResultGroup)).toBe(65)
    expect(favorableOf({ ...(groups[0] as ResultGroup), questions: [] })).toBeNull()
    expect(topicSections((groups[1] as ResultGroup).questions).map((section) => section.topic)).toEqual([
      'Time',
      'Liderança',
    ])
    expect(splitOf({ mean: 4, favorable: 60, unfavorable: 15, score: null, distribution: {} })).toEqual({
      favorable: 60,
      neutral: 25,
      unfavorable: 15,
    })
  })

  it('shows the result per group, hides small numbers and keeps the named answers folded', () => {
    const results = exampleResults(closedSurvey.summary.id, fixtureSession)
    const company = results.groups.find((item) => item.key === 'company') as ResultGroup
    const html = render(<SurveyResultsView results={results} />)
    expect(html).toContain('eNPS')
    expect(html).toContain(String(enpsOf(company)))
    expect(html).toContain('grupos ficaram de fora.')
    expect(html).toContain('Grupo com menos de 5 respostas não aparece, para ninguém ser identificado.')
    expect(html).toContain('Autonomia no dia a dia')
    expect(html).toContain('Mostrar as respostas com nome (2)')
    expect(html).not.toContain('Gostaria de uma conversa')
    expect(html).toContain('role="img" aria-label="')
    expect(html).not.toMatch(/<select(?![^>]*aria-hidden="true")/)
    const sales = render(
      <SurveyResultsView results={results} />,
      fixtureSession,
      `/?group=${exampleTeamIds.renewals}`,
    )
    expect(sales).toContain('Menos de 5 respostas: o número fica escondido.')
    const leaderHtml = render(
      <SurveyResultsView results={exampleResults(closedSurvey.summary.id, leader)} />,
      leader,
    )
    expect(leaderHtml).not.toContain('Respostas com nome')
    const openHtml = render(<SurveyResultsView results={exampleResults(open.summary.id, fixtureSession)} />)
    expect(openHtml).toContain('Os temas aparecem quando a pesquisa fecha.')
    const empty = render(<SurveyResultsView results={{ ...results, groups: [], hiddenGroups: 0 }} />)
    expect(empty).toContain('Nenhum grupo chegou a 5 respostas.')
    expect(empty).toContain('Esta pesquisa já fechou.')
  })

  it('sends the draft, the open and the delete, and keeps the error code', async () => {
    calls = []
    const detail = exampleSurvey(draftPulse.summary.id, fixtureSession)
    const input = surveyInputOf({
      ...stateOfProposal('', exampleProposal({ kind: 'survey', objective: null })),
      name: 'Clima de março',
      opensOn: '2027-03-01',
      closesOn: '2027-03-15',
    })
    await createSurvey(input, reply(201, detail))
    expect(calls[0]?.path).toBe('/api/pulse/surveys')
    expect(calls[0]?.init?.method).toBe('POST')
    expect(JSON.parse(String(calls[0]?.init?.body))).toEqual(input)
    await openSurvey(detail.id, reply(200, detail))
    expect(calls[1]?.path).toBe(`/api/pulse/surveys/${detail.id}/open`)
    await deleteSurvey(detail.id, reply(200, { ok: true }))
    expect(calls[2]?.init?.method).toBe('DELETE')
    expect(calls[2]?.init?.body).toBeUndefined()
    const failed = await createSurvey(input, reply(422, { error: 'audience_too_small' })).catch(
      (error) => error,
    )
    expect(failed).toBeInstanceOf(ClimateRequestError)
    expect((failed as ClimateRequestError).code).toBe('audience_too_small')
    const proposal = exampleProposal({ kind: null, objective: 'Carga de trabalho' })
    const got = await proposeSurvey({ kind: null, objective: 'Carga de trabalho' }, reply(200, proposal))
    expect(calls[4]?.path).toBe('/api/pulse/proposals')
    expect(JSON.parse(String(calls[4]?.init?.body))).toEqual({ kind: null, objective: 'Carga de trabalho' })
    expect(got.kind).toBe('pulse')
    const refused = await proposeSurvey(
      { kind: null, objective: null },
      reply(403, { error: 'forbidden' }),
    ).catch((error) => error)
    expect(refused).toBeInstanceOf(ClimateRequestError)
  })
})
