import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { starterRubric } from '../../../../src/conversations/rubric.js'
import { renderSignedIn } from '../../app/test-render.js'
import { fixtureSession } from '../../session/fixture-session.js'
import type { Session } from '../../session/session.js'
import { type Contact, publishRubric, SendError, saveRubricDraft } from './api.js'
import { ConversationBody, ConversationsTable, LeadersLinks } from './conversations-page.js'
import {
  conversationExample,
  exampleConversationIds,
  leaderExample,
  leadersExample,
  mineExample,
} from './example-data.js'
import { feature } from './feature.js'
import { LeaderBody, LeaderLoading, OneOnOneCalendar } from './leader-page.js'
import { filterLeaders, LeadersKpis, LeadersTable, teamsOfLeaders } from './leaders-page.js'
import { addCriterion, changeCriterion, keyFor, removeCriterion, rubricProblems } from './rubric-edit.js'
import { RubricEditor, rubricBlueprint, rubricStatus } from './rubric-page.js'
import { alertText, clock, contactLine, percent, relativeDay, scoreText } from './view.js'

const peopleTeam: Session = { ...fixtureSession, roles: ['employee', 'people_team'] }
const employee: Session = { ...fixtureSession, roles: ['employee'] }
const admin: Session = { ...fixtureSession, roles: ['employee', 'admin'] }
const viewerId = fixtureSession.person.id
const otherLeader = '00000000-0000-4000-8000-000000000301'

const inRouter = (node: React.ReactNode) => renderToStaticMarkup(<MemoryRouter>{node}</MemoryRouter>)

function recorder(response: Response) {
  const calls: { url: string; init: RequestInit | undefined }[] = []
  const fetcher = (async (url: string, init?: RequestInit) => {
    calls.push({ url, init })
    return response.clone()
  }) as unknown as typeof fetch
  return { calls, fetcher }
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

describe('leadership', () => {
  it('shows Lideranças only to the people team and Minhas conversas to everyone', () => {
    expect(renderSignedIn('/leadership', peopleTeam, [feature])).toContain('href="/leadership"')
    expect(renderSignedIn('/me/conversations', peopleTeam, [feature])).toContain('href="/me/conversations"')
    expect(renderSignedIn('/leadership', employee, [feature])).not.toContain('href="/leadership"')
    expect(renderSignedIn('/leadership', admin, [feature])).not.toContain('href="/leadership"')
    expect(renderSignedIn('/me/conversations', employee, [feature])).toContain('href="/me/conversations"')
  })

  it('counts the leaders the person leads and says when the link opens the people area', () => {
    const inside = inRouter(<LeadersLinks leads count={3} away={false} />)
    expect(inside).toContain('href="/me/leadership"')
    expect(inside).toContain('Ver as 3 lideranças que você acompanha')
    const away = inRouter(<LeadersLinks leads count={3} away />)
    expect(away).toContain('Você acompanha 3 lideranças.')
    expect(away).toMatch(/href="\/leadership"[^>]*>Ver em Gente e DP</)
    expect(inRouter(<LeadersLinks leads count={0} away />)).not.toContain('Ver em Gente e DP')
    expect(inRouter(<LeadersLinks leads={false} count={0} away />)).toBe('')
  })

  it('sums the period in four numbers and lists each leader with contacts, score, feedbacks and alerts', () => {
    const data = leadersExample('15d')
    const kpis = inRouter(<LeadersKpis data={data} />)
    expect(kpis).toContain('falaram com todo o time')
    expect(kpis).toContain(percent(data.totals.feedbacks.withExample, data.totals.feedbacks.given))
    const html = inRouter(<LeadersTable data={data} period="15d" />)
    expect(html).toContain(`href="/leadership/${otherLeader}"`)
    expect(html).toContain('Com quem falou em 15 dias')
    expect(html).toContain('3 de 6')
    expect(html).toContain('5,8')
    expect(html).toContain('6 · 1 com exemplo')
    expect(html).toContain('1 sem conversa há 34 dias')
    expect(html).toContain('sem nota')
    const month = inRouter(<LeadersTable data={leadersExample('month')} period="month" />)
    expect(month).toContain(`href="/leadership/${otherLeader}?period=month"`)
    expect(month).toContain('Com quem falou no mês')
  })

  it('finds a leader by name or team, filters by team and says when nothing matches', () => {
    const data = leadersExample('15d')
    const first = data.leaders[0]
    expect(
      filterLeaders(data.leaders, { query: first.leader.name.slice(0, 4).toUpperCase(), team: null }),
    ).toContain(first)
    const team = teamsOfLeaders(data.leaders)[0]
    const byTeam = filterLeaders(data.leaders, { query: '', team })
    expect(byTeam.length).toBeGreaterThan(0)
    expect(byTeam.every((row) => row.leader.teamName === team)).toBe(true)
    const html = inRouter(
      <LeadersTable data={data} period="15d" initialFilter={{ query: 'zzzz', team: null }} />,
    )
    expect(html).toContain('Nenhuma liderança com esses filtros.')
    expect(html).toContain('Limpar filtros')
    const all = inRouter(<LeadersTable data={data} period="15d" />)
    expect(all).toContain('Buscar liderança ou time')
    expect(all).toContain(`${data.leaders.length} lideranças`)
  })

  it('shows an empty state when nobody leads a team', () => {
    const data = { ...leadersExample(), leaders: [] }
    const empty = inRouter(<LeadersTable data={data} period="15d" />)
    expect(empty).toContain('Nenhuma liderança para acompanhar')
    expect(empty).toMatch(/class="e-empty".*href="\/leadership\/rubric"/)
    expect(inRouter(<LeadersKpis data={data} />)).toBe('')
  })

  it('leaves the rubric link to the unpublished notice when nobody leads a team', () => {
    const data = { ...leadersExample(), leaders: [], rubric: null }
    const empty = inRouter(<LeadersTable data={data} period="15d" />)
    expect(empty).toContain('Nenhuma liderança para acompanhar')
    expect(empty).not.toContain('href="/leadership/rubric"')
  })

  it('shows another leader only by aggregates, with no meeting table and no feedback quote', () => {
    const view = leaderExample(otherLeader, '15d', viewerId)
    expect(view.content).toBeNull()
    const html = inRouter(<LeaderBody view={view} self={false} />)
    expect(html).toContain('conversaram com a liderança em 15 dias')
    expect(html).toContain('Cadência de conversa')
    expect(html).toContain('Últimas 12 semanas')
    expect(html).toContain('Na régua do 1:1')
    expect(html).toContain('Qualidade do feedback')
    expect(html).toContain('Saiu com combinado e prazo')
    expect(html).toContain('1 de 4')
    expect(html).toContain('fica só com quem estava na conversa')
    expect(html).not.toContain('Reuniões na régua')
    expect(html).not.toContain('Feedbacks que você deu')
    expect(html).not.toContain('<q>')
  })

  it('draws twelve weeks per person and waits for the rubric before showing quality', () => {
    const view = leaderExample(otherLeader, '15d', viewerId)
    const html = inRouter(<LeaderBody view={view} self={false} />)
    const person = view.summary.contacts[0]
    expect(person?.weeks).toHaveLength(12)
    expect(html.match(/class="ld-week( ld-week-talked)?"/g)?.length).toBe(
      view.summary.contacts.length * 12 + 2,
    )
    const unpublished = { ...view, rubric: null }
    const people = inRouter(<LeaderBody view={unpublished} self={false} canPublish />)
    expect(people).toContain('aparecem quando a régua for publicada')
    expect(people).toContain('href="/leadership/rubric"')
    expect(people).toContain('feedbacks em 15 dias')
    expect(people).not.toContain('Na régua do 1:1')
    const own = inRouter(<LeaderBody view={unpublished} self canPublish />)
    expect(own).toContain('quando o time de Gente publicar a régua')
    expect(own).not.toContain('href="/leadership/rubric"')
  })

  it('loads the leader page in its own shape: who leads, the contacts, the meetings and the feedbacks', () => {
    const html = renderToStaticMarkup(<LeaderLoading />)
    expect(html).toMatch(/role="status"[^>]*><span class="e-visually-hidden">Carregando a liderança<\/span>/)
    expect(html).toContain('<div class="ld-loading-bones" aria-hidden="true">')
    expect(html.match(/class="ld-bone-row ld-bone-person"/g)).toHaveLength(4)
    expect(html.match(/class="ld-bone-row"/g)).toHaveLength(3)
    expect(html.match(/class="ld-bone-row ld-bone-lines"/g)).toHaveLength(2)
    expect(html.match(/class="ld-bone-kpi"/g)).toHaveLength(4)
    expect(html).toContain('class="ld-hero"')
    expect(html).not.toContain('e-card')
    const own = renderToStaticMarkup(<LeaderLoading own />)
    expect(own).not.toContain('class="ld-hero"')
    expect(own).toContain('class="ld-grid"')
  })

  it('shows the leader their own meetings on the rubric and the feedbacks they gave', () => {
    const view = leaderExample(viewerId, '15d', viewerId)
    const html = inRouter(<LeaderBody view={view} self own />)
    expect(html).toContain('conversaram com você em 15 dias')
    expect(html).not.toContain('ld-hero-name')
    expect(html).toContain('Reuniões na régua')
    expect(html).toMatch(
      /<section class="ld-tbl-wrap ld-meetings-wrap" aria-label="Pontos da régua cumpridos em cada reunião" tabindex="0">/,
    )
    expect(html).toContain(`href="/me/conversations/${exampleConversationIds.first}"`)
    expect(html).toContain('não vale')
    expect(html).toContain('Feedbacks que você deu')
    expect(html).toContain('Você precisa se organizar melhor.')
    expect(html).toContain('Jeito melhor, pela IA:')
    expect(html).toContain('Qualidade do feedback')
    expect(html).not.toMatch(/next_step|sem exemplo|sem próximo/)
    expect(html).toContain('Faltou. Diz o que fazer igual ou diferente da próxima vez.')
    expect(html).toContain('Cumpriu. Fala de uma situação real, não de um traço da pessoa.')
    expect(html).toContain('<span class="e-visually-hidden">Faltou: </span>Próximo passo')
    expect(html).toContain('reunião gravada pelo Zum-Zum')
    expect(html).toContain('A IA confere na transcrição cada ponto da régua')
    expect(html).toContain('conversas diretas no Slack')
    expect(html).toContain('há mais dias do que o prazo da régua')
  })

  it('lists my conversations and opens one with its rubric, agreements and feedbacks', () => {
    const list = inRouter(<ConversationsTable data={mineExample('15d')} />)
    expect(list).toContain('1:1 com Caetano Brandão')
    expect(list).toContain('sua liderança')
    expect(inRouter(<ConversationsTable data={{ ...mineExample(), conversations: [] }} />)).toContain(
      'Nenhuma conversa no período',
    )
    const html = inRouter(
      <ConversationBody
        conversation={conversationExample(exampleConversationIds.first)}
        viewerId={viewerId}
      />,
    )
    expect(html).toContain('Na régua do 1:1')
    expect(html).toContain('6,5')
    expect(html).toContain('18:30')
    expect(html).toContain('A conversa terminou sem combinado.')
    expect(html).toContain('seu, para Caetano Brandão')
    expect(html).toContain('você e Caetano')
  })

  it('edits the rubric parts and blocks a publish while the weights do not add up to 100', () => {
    expect(keyFor('Pergunta aberta', ['result'])).toBe('pergunta_aberta')
    expect(keyFor('Falou de resultado', ['falou_de_resultado'])).toBe('falou_de_resultado_2')
    expect(keyFor('123', [])).toBe('point')
    expect(rubricProblems(starterRubric)).toEqual([])
    const added = addCriterion(starterRubric, 'one_on_one', 'Novo ponto')
    expect(added.parts.one_on_one.criteria).toHaveLength(5)
    expect(added.parts.one_on_one.criteria[4]?.weight).toBe(1)
    expect(rubricProblems(added)).toEqual(['1:1: os pesos precisam somar 100.'])
    const fixed = changeCriterion(changeCriterion(added, 'one_on_one', 0, { weight: 24 }), 'one_on_one', 4, {
      name: '',
    })
    expect(rubricProblems(fixed)).toEqual(['1:1: cada ponto precisa de nome.'])
    expect(removeCriterion(starterRubric, 'feedback', 0).parts.feedback.criteria).toHaveLength(3)
    const days = { ...starterRubric, minimum: { oneOnOneEveryDays: 3, noConversationDays: 30 } }
    expect(rubricProblems(days)).toEqual(['O mínimo vai de 7 a 90 dias.'])
  })

  it('tells the version in effect or the draft, and hides the buttons from who cannot edit', () => {
    const version = {
      version: 1,
      definition: starterRubric,
      source: 'starter' as const,
      savedBy: null,
      savedAt: '2026-12-01T12:00:00.000Z',
      publishedBy: viewerId,
      publishedAt: '2026-12-02T12:00:00.000Z',
      effectiveFrom: '2026-12-03',
    }
    const rubric = { current: version, draft: null, versions: [version] }
    expect(rubricStatus(rubric, '2026-12-16')).toBe('v1 em vigor desde 3 de dez')
    const draft = { ...version, version: 2, publishedAt: null, publishedBy: null, effectiveFrom: null }
    expect(rubricStatus({ current: version, draft, versions: [draft, version] }, '2026-12-16')).toBe(
      'rascunho v2',
    )
    const scheduled = { ...version, version: 2, effectiveFrom: '2026-12-17' }
    expect(
      rubricStatus({ current: version, draft: null, versions: [scheduled, version] }, '2026-12-16'),
    ).toBe('v2 vale a partir de 17 de dez')
    const props = { rubric, section: 'one_on_one' as const, onSection: () => {}, onSaved: () => {} }
    const editable = inRouter(<RubricEditor {...props} editable />)
    expect(editable).toContain('Publicar e valer amanhã')
    expect(editable).not.toMatch(/<button[^>]*disabled/)
    expect(editable).toContain('Rascunho pela IA')
    expect(editable).toContain('Os pesos somam 100')
    expect(editable).toMatch(/<textarea[^>]*class="ld-input ld-input-detail"[^>]*rows="1"/)
    const reader = inRouter(<RubricEditor {...props} editable={false} />)
    expect(reader).toContain('Só Gente muda a régua.')
    expect(reader).not.toContain('Publicar e valer amanhã')
    expect(reader).toContain('readOnly')
    const who = inRouter(<RubricEditor {...props} section="visibility" editable={false} />)
    expect(who).toContain('Quem estava na conversa')
    expect(who).toContain('só a média')
  })

  it('saves the draft and publishes through the conversations routes', async () => {
    const version = {
      version: 2,
      definition: starterRubric,
      source: 'person',
      savedBy: viewerId,
      savedAt: '2026-12-16T12:00:00.000Z',
      publishedBy: null,
      publishedAt: null,
      effectiveFrom: null,
    }
    const save = recorder(json(version))
    await saveRubricDraft(starterRubric, save.fetcher)
    expect(save.calls[0]?.url).toBe('/api/conversations/rubric/draft')
    expect(save.calls[0]?.init?.method).toBe('PUT')
    expect(JSON.parse(String(save.calls[0]?.init?.body))).toEqual({ definition: starterRubric })
    const publish = recorder(json({ error: 'invalid_state' }, 409))
    const failure = await publishRubric(publish.fetcher).catch((error: unknown) => error)
    expect(publish.calls[0]?.url).toBe('/api/conversations/rubric/publish')
    expect(failure).toBeInstanceOf(SendError)
    expect((failure as SendError).code).toBe('invalid_state')
  })

  it('says there was no conversation when there never was one, so the cards agree with the count', () => {
    const silent: Contact = {
      person: { id: otherLeader, name: 'Bruna Lima', preferredName: null },
      lastAt: null,
      channel: null,
      kind: null,
      daysWithout: 0,
      late: false,
      inPeriod: false,
      weeks: [],
    }
    expect(contactLine(silent)).toEqual({ text: 'sem conversa', late: false })
    expect(contactLine({ ...silent, daysWithout: 40, late: true })).toEqual({
      text: 'sem conversa',
      late: true,
    })
  })

  it('writes the contact, the score, the alerts and the second in plain Portuguese', () => {
    const [summary] = leadersExample().leaders.filter((row) => row.leader.id === otherLeader)
    const lines = summary?.contacts.map(contactLine) ?? []
    expect(lines).toContainEqual({ text: '1:1 · ontem', late: false })
    expect(lines).toContainEqual({ text: '34 dias', late: true })
    expect(alertText({ kind: 'no_conversation', people: 2, days: 40 })).toBe('2 sem conversa há 40 dias')
    expect(
      alertText({ kind: 'weak_criterion', part: 'one_on_one', key: 'agenda', name: 'Liderado trouxe pauta' }),
    ).toBe('pouco “liderado trouxe pauta”')
    expect(scoreText(7)).toBe('7,0')
    expect(scoreText(null)).toBeNull()
    expect(percent(1, 0)).toBeNull()
    expect(clock(402)).toBe('06:42')
    const now = new Date('2026-12-16T15:00:00.000Z')
    expect(relativeDay('2026-12-16T13:00:00.000Z', now)).toBe('hoje')
    expect(relativeDay('2026-12-15T13:00:00.000Z', now)).toBe('ontem')
    expect(relativeDay('2026-11-20T13:00:00.000Z', now)).toBe('20/11')
  })
})

describe('rubricBlueprint', () => {
  it('draws the part title and one row per criterion, between one and eight', () => {
    expect(rubricBlueprint(3)).toHaveLength(4)
    expect(rubricBlueprint(0)).toHaveLength(2)
    expect(rubricBlueprint(12)).toHaveLength(9)
    expect(rubricBlueprint(2)[1]?.blocks).toEqual([{ kind: 'head', control: 240 }])
  })
})

describe('the 1:1 agenda of a leader', () => {
  const who = (name: string) => ({ id: name, name, preferredName: null })
  const now = new Date('2027-03-10T15:00:00Z')

  it('splits the next 1:1s from the history and marks each one', () => {
    const html = inRouter(
      <OneOnOneCalendar
        now={now}
        items={[
          {
            person: who('Bruna Lima'),
            startsAt: '2027-03-03T13:00:00.000Z',
            status: 'held',
            onCalendar: true,
          },
          {
            person: who('Caio Reis'),
            startsAt: '2027-03-05T13:00:00.000Z',
            status: 'cancelled',
            onCalendar: true,
          },
          {
            person: who('Bruna Lima'),
            startsAt: '2027-03-17T13:00:00.000Z',
            status: 'scheduled',
            onCalendar: true,
          },
        ]}
      />,
    )
    const [next, history] = html.split('Histórico')
    expect(next).toContain('Próximas')
    expect(next).toContain('1 reunião')
    expect(next).toContain('qua, 17 de mar · 10:00')
    expect(next).not.toContain('>marcada')
    expect(history).toContain('2 reuniões')
    expect(history).toContain('desmarcada')
    expect(history?.indexOf('Caio Reis')).toBeLessThan(history?.indexOf('Bruna Lima') ?? 0)
    expect(html).not.toContain('Ver as')
  })

  it('says which 1:1 was recorded outside the calendar', () => {
    const html = inRouter(
      <OneOnOneCalendar
        now={now}
        items={[
          {
            person: who('Bruna Lima'),
            startsAt: '2027-03-03T13:00:00.000Z',
            status: 'held',
            onCalendar: false,
          },
          {
            person: who('Caio Reis'),
            startsAt: '2027-03-05T13:00:00.000Z',
            status: 'held',
            onCalendar: true,
          },
        ]}
      />,
    )
    expect(html).toContain('qua, 3 de mar · 10:00 · fora da agenda')
    expect(html.match(/· fora da agenda/g)).toHaveLength(1)
  })

  it('shows six 1:1s in each list and marks only the cancelled ones ahead', () => {
    const ahead = Array.from({ length: 8 }, (_, index) => ({
      person: who('Bruna Lima'),
      startsAt: `2027-03-${String(11 + index).padStart(2, '0')}T13:00:00.000Z`,
      status: index === 1 ? ('cancelled' as const) : ('scheduled' as const),
      onCalendar: true,
    }))
    const html = inRouter(<OneOnOneCalendar now={now} items={ahead} />)
    expect(html.match(/ld-calendar-row/g)).toHaveLength(6)
    expect(html).toContain('Ver as 8')
    expect(html).toContain('desmarcada')
    expect(html).not.toContain('>marcada')
  })

  it('says when there is nothing on the calendar and shows the section only when the calendar is read', () => {
    const html = inRouter(<OneOnOneCalendar now={now} items={[]} />)
    expect(html).toContain('Nenhuma 1:1 nesse período')
    expect(html).toContain('Nem nas últimas 12 semanas nem nas próximas 4.')
    expect(html).not.toContain('nenhuma</span>')
    const view = leaderExample(otherLeader, '15d', viewerId)
    expect(inRouter(<LeaderBody view={{ ...view, calendar: null }} self={false} />)).not.toContain(
      'Agenda de 1:1',
    )
    expect(inRouter(<LeaderBody view={view} self={false} />)).toContain('Agenda de 1:1')
  })
})
