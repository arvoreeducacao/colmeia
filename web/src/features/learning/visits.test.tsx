import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { renderSignedIn } from '../../app/test-render.js'
import { fixtureSession } from '../../session/fixture-session.js'
import type { Session } from '../../session/session.js'
import { mineExample, trackPeopleExample } from './example-data.js'
import { feature } from './feature.js'
import { MyTracksView } from './my-tracks-page.js'
import { trainingCsv } from './training-csv.js'
import { TrainingProof } from './training-page.js'
import { startVisit } from './use-visit.js'
import { PersonViewsView } from './views-page.js'
import type { ContentWatch, PersonWatch } from './visits-api.js'
import { personViewsExample, trackWatchExample } from './visits-example.js'
import { duration, moment, opensText, situation, viewsSummary, watched } from './visits-view.js'

const inRouter = (node: React.ReactNode) => renderToStaticMarkup(<MemoryRouter>{node}</MemoryRouter>)
const now = new Date('2026-12-28T15:00:00Z')
const nobody = async () => ({ sent: 0, failed: 0 })
const watch = (extra: Partial<PersonWatch> = {}): PersonWatch => ({
  personId: 'p',
  seconds: 60,
  lastAt: null,
  idleDays: 0,
  stalled: false,
  quick: false,
  remindedOn: null,
  ...extra,
})

describe('counting a visit in the browser', () => {
  it('counts only while the page is in front', () => {
    let time = 0
    let visible = true
    const sent: number[] = []
    const visit = startVisit({ now: () => time, visible: () => visible, send: (value) => sent.push(value) })
    visit.beat()
    expect(sent).toEqual([])
    visit.open()
    time = 30_000
    visit.beat()
    visible = false
    time = 40_000
    visit.change()
    time = 500_000
    visit.beat()
    visible = true
    visit.change()
    time = 510_000
    visit.stop()
    expect(sent).toEqual([0, 30, 40, 50])
  })

  it('sends nothing when the page closes before it settles', () => {
    const sent: number[] = []
    const visit = startVisit({ now: () => 0, visible: () => true, send: (value) => sent.push(value) })
    visit.stop()
    expect(sent).toEqual([])
  })
})

describe('reading the time', () => {
  it('writes the time and the last access', () => {
    expect([20, 60, 34 * 60, 60 * 60, 6_720].map(duration)).toEqual([
      'menos de 1 min',
      '1 min',
      '34 min',
      '1h00',
      '1h52',
    ])
    expect(moment('2026-12-28T12:40:00Z', now)).toBe('Hoje, 9h40')
    expect(moment('2026-12-28T01:05:00Z', now)).toBe('Ontem, 22h05')
    expect(moment('2026-12-18T12:00:00Z', now)).toBe('18 de dezembro')
  })

  it('names the situation of each person', () => {
    const label = (stage: 'done' | 'in_progress' | 'not_started', item?: PersonWatch) =>
      situation({ stage }, item).label
    expect(label('done', watch())).toBe('Concluiu')
    expect(label('done', watch({ quick: true }))).toBe('Concluiu em pouco tempo')
    expect(label('in_progress', watch())).toBe('Em andamento')
    expect(label('in_progress', watch({ stalled: true, idleDays: 2 }))).toBe('Parou há 2 dias')
    expect(label('not_started')).toBe('Não começou')
  })

  it('never shows more minutes than the video has, nor minutes for what opens outside', () => {
    const video = personViewsExample.contents[0] as ContentWatch
    expect(watched({ ...video, seconds: 9_999 })).toEqual({ text: '6 de 6 min', share: 100 })
    const material = personViewsExample.contents.find((item) => item.kind === 'material') as ContentWatch
    expect(watched(material)).toEqual({ text: 'Concluído', share: null })
    expect(opensText({ ...video, opens: 0 })).toBe('Concluiu antes da contagem')
  })

  it('says where the person stopped', () => {
    expect(viewsSummary(personViewsExample, false)).toBe(
      '1h42 em Onboarding. Parou em "Quem é quem nas lideranças".',
    )
    const empty = {
      ...personViewsExample,
      contents: personViewsExample.contents.map((item) => ({ ...item, opens: 0 })),
    }
    const untouched = empty.contents.map((item) => ({ ...item, state: 'open' as const }))
    expect(viewsSummary({ ...empty, contents: untouched }, true)).toBe(
      'Você ainda não abriu nada em Onboarding.',
    )
    expect(viewsSummary(empty, true)).toBe('Você fez uma parte de Onboarding antes de a contagem começar.')
    expect(viewsSummary({ ...empty, completed: true }, false)).toBe(
      'Concluiu Onboarding antes de a contagem começar.',
    )
  })
})

describe('the pages of the time', () => {
  it('shows the time only when the people team reads the list', () => {
    const plain = inRouter(<TrainingProof data={trackPeopleExample} />)
    expect(plain).not.toContain('Último acesso')
    expect(plain).not.toContain('Lembrar quem falta')
    const html = inRouter(
      <TrainingProof data={trackPeopleExample} watch={trackWatchExample} now={now} onRemind={nobody} />,
    )
    expect(html).toContain('Último acesso')
    expect(html).toContain('Concluiu em pouco tempo')
    expect(html).toContain('Lembrar quem falta')
    expect(html).toContain('href="/tracks/security/people/person-rita-moraes"')
    expect(html).toContain('Ver o certificado de Rita Moraes')
  })

  it('adds the time to the spreadsheet of the people team', () => {
    const [head, first] = trainingCsv(trackPeopleExample.people, false, trackWatchExample).split('\r\n')
    expect(head).toContain('Tempo em minutos,Último acesso')
    expect(first).toContain(',150,')
  })

  it('tells who reads the numbers and hides the reminder from the person', () => {
    const team = inRouter(<PersonViewsView views={personViewsExample} onRemind={nobody} />)
    expect(team).toContain('Lembrar do que falta')
    expect(team).toContain('Lívia vê os próprios números em Trilhas')
    const own = inRouter(<PersonViewsView views={personViewsExample} own />)
    expect(own).toContain('O meu tempo')
    expect(own).toContain('A sua liderança vê só quem concluiu a trilha, sem o tempo.')
    expect(own).not.toContain('Lembrar')
    const reminded = { ...personViewsExample, remindedOn: '2026-12-28' }
    const today = inRouter(<PersonViewsView views={reminded} now={now} onRemind={nobody} />)
    expect(today).toContain('Lembrete enviado hoje.')
    expect(today).not.toContain('Lembrar do que falta')
  })

  it('has its routes and the way to it from my track', () => {
    const team: Session = { ...fixtureSession, roles: ['employee', 'people_team'] }
    expect(renderSignedIn('/tracks/onboarding/people/someone', team, [feature])).toContain('Trilhas')
    expect(renderSignedIn('/me/tracks/onboarding/time', fixtureSession, [feature])).toContain('Trilhas')
    const [track] = mineExample.tracks
    const mine = inRouter(<MyTracksView mine={mineExample} requestedId={track?.id ?? null} />)
    expect(mine).toContain(`href="/me/tracks/${track?.id}/time"`)
  })
})
