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
  type ResultGroup,
  resultsSchema,
  surveyDetailSchema,
  surveySummarySchema,
  teamOptions,
  toggleTeam,
} from './climate-api.js'
import {
  emptySurveyForm,
  nextKey,
  SurveyEditor,
  surveyInputOf,
  surveyProblem,
  switchKind,
} from './climate-editor-page.js'
import {
  climateExamples,
  exampleChart,
  exampleModel,
  exampleResults,
  exampleSurvey,
  exampleSurveys,
} from './climate-example.js'
import { audienceLabel, groupSurveys, SurveyList, shareOf } from './climate-list-page.js'
import {
  enpsOf,
  favorableOf,
  orderGroups,
  SurveyResultsView,
  splitOf,
  topicSections,
} from './climate-results.js'
import { actionError, audienceNames, countsLine, SurveyView } from './climate-survey-page.js'
import { feature } from './feature.js'

const asPerson = (key: string, roles: Session['roles'] = ['employee']): Session => ({
  ...fixtureSession,
  person: { ...fixtureSession.person, id: examplePeopleIds[key] ?? key },
  roles,
})

const admin = asPerson('joana', ['employee', 'admin'])
const leader = asPerson('jorge')
const employee = asPerson('nina')
const starters = { survey: starterQuestions.survey, pulse: starterQuestions.pulse }
const teams = teamOptions(exampleChart().areas)
const { openSurvey: open, draftPulse, closedPulse, closedSurvey } = climateExamples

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
  it('shows the climate entry to whoever manages surveys and a team entry to the others', () => {
    const slotsOf = (session: Session) => navItems(buildNav([feature], session)).map((item) => item.slot)
    expect(slotsOf(fixtureSession)).toContain('climate')
    expect(slotsOf(admin)).toContain('climate')
    expect(slotsOf(fixtureSession)).not.toContain('team_climate')
    expect(slotsOf(leader)).toEqual(['team_climate'])
    expect(renderSignedIn('/climate', fixtureSession, [feature])).toContain('href="/climate"')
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
      closedSurvey.summary,
      draftPulse.summary,
      closedPulse.summary,
      open.summary,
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

  it('lists the surveys with the answer count and a leader empty state', () => {
    const html = render(<SurveyList surveys={exampleSurveys(fixtureSession)} />)
    expect(html).toContain('34 de 52 responderam (65%)')
    expect(html).toContain('1 de jun a 12 de jun · 72% responderam')
    expect(html).toContain(`href="/climate/surveys/${open.summary.id}"`)
    expect(html).toContain('Rascunhos')
    expect(render(<SurveyList surveys={[]} leader />)).toContain('Nenhuma pesquisa para o seu time')
  })

  it('checks the draft like the server schema', () => {
    const form = emptySurveyForm(starters)
    expect(surveyProblem(form)).toBe('Dê um nome com 3 letras ou mais.')
    const named = { ...form, name: 'Clima de março', opensOn: '2027-03-01', closesOn: '2027-03-15' }
    expect(surveyProblem(named)).toBeNull()
    expect(surveyProblem({ ...named, closesOn: '2027-02-01' })).toBe(
      'O dia em que fecha não pode vir antes do dia em que abre.',
    )
    expect(surveyProblem({ ...named, everyone: false })).toBe('Escolha pelo menos uma área.')
    const input = surveyInputOf(named)
    expect(input.teamIds).toBeNull()
    expect(surveyInputSchema.parse(input).questions).toHaveLength(starterQuestions.survey.length)
    expect(surveyInputOf({ ...named, teamIds: ['x'] }).teamIds).toBeNull()
    expect(surveyInputOf({ ...named, everyone: false, teamIds: ['x'] }).teamIds).toEqual(['x'])
    const pulse = switchKind(named, 'pulse', starters)
    expect(pulse.questions).toHaveLength(3)
    const crowded = {
      ...pulse,
      questions: [...pulse.questions, ...pulse.questions].map((question, index) => ({
        ...question,
        key: `question_${index}`,
      })),
    }
    expect(surveyProblem(crowded)).toBe(
      'Um pulso tem no máximo 5 perguntas. Tire as que sobram ou escolha pesquisa de clima.',
    )
  })

  it('keeps questions the person changed when the kind changes, and gives new questions free keys', () => {
    const form = emptySurveyForm(starters)
    const changed = { ...form, questions: form.questions.slice(0, 2) }
    expect(switchKind(changed, 'pulse', starters).questions).toHaveLength(2)
    expect(nextKey([{ key: 'question_2', text: '', kind: 'scale', topic: '' }])).toBe('question_3')
    const blank = surveyInputOf({
      ...form,
      questions: [{ key: 'a', text: ' Oi? ', kind: 'open', topic: ' ' }],
    })
    expect(blank.questions?.[0]).toEqual({ key: 'a', text: 'Oi?', kind: 'open', topic: null })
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

  it('edits the draft with the shared controls only and shows the areas only when asked', () => {
    const html = render(<SurveyEditor survey={null} starters={starters} teams={teams} />)
    expect(html).toContain('role="radiogroup"')
    expect(html).toContain('Empresa toda')
    expect(html).not.toContain('Áreas que respondem')
    expect(html).toContain(starterQuestions.survey[0]?.text ?? '')
    expect(html).not.toContain('type="checkbox"')
    expect(html).not.toContain('type="radio"')
    expect(html).not.toMatch(/<select(?![^>]*aria-hidden="true")/)
    const draft = exampleSurvey(draftPulse.summary.id, fixtureSession)
    const editing = render(<SurveyEditor survey={draft} starters={starters} teams={teams} />)
    expect(editing).toContain('Áreas que respondem')
    expect(editing).toContain('role="checkbox"')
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
    expect(leaderView).toContain('34 de 52 responderam')
    expect(leaderView).toContain('Resultado parcial')
    expect(audienceNames(null, teams)).toBe('Empresa toda')
    expect(audienceNames(['unknown'], teams)).toBe('1 área')
    expect(countsLine(openDetail)).toEqual([
      '34 de 52 responderam',
      '4 respondendo agora',
      '13 ainda não começaram',
      '1 sem contato no Slack',
    ])
    expect(actionError(new ClimateRequestError(422, 'audience_too_small'))).toContain('menos de 5 pessoas')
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
    expect(html).toContain('ficaram de fora por terem menos de 5 respostas')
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
    expect(empty).toContain('Ainda não há resultado para mostrar')
  })

  it('sends the draft, the open and the delete, and keeps the error code', async () => {
    calls = []
    const detail = exampleSurvey(draftPulse.summary.id, fixtureSession)
    const input = surveyInputOf({
      ...emptySurveyForm(starters),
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
  })
})
