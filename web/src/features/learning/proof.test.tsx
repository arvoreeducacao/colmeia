import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { renderSignedIn } from '../../app/test-render.js'
import { fixtureSession } from '../../session/fixture-session.js'
import type { Session } from '../../session/session.js'
import { CertificateArticle, CertificatePending, CertificateView } from './certificate-page.js'
import {
  certificateExample,
  doneExample,
  lessonExample,
  mineExample,
  overviewExample,
  teamExample,
  teamPeopleExample,
  trackPeopleExample,
} from './example-data.js'
import { feature } from './feature.js'
import { LessonRunner } from './lesson-page.js'
import { MyTracksView } from './my-tracks-page.js'
import { TrackView } from './tracks-page.js'
import { csvCell, trainingCsv } from './training-csv.js'
import { filterPeople, formatDay, stageCounts, TrainingProof } from './training-page.js'

const inRouter = (node: React.ReactNode) => renderToStaticMarkup(<MemoryRouter>{node}</MemoryRouter>)
const peopleTeam: Session = { ...fixtureSession, roles: ['employee', 'people_team'] }
const { people } = trackPeopleExample

describe('proof of training', () => {
  it('counts, filters and searches the people of a track', () => {
    expect(stageCounts(people)).toEqual({ done: 3, in_progress: 4, not_started: 2 })
    expect(filterPeople(people, 'done', '').map((person) => person.name)).toEqual([
      'Rita Moraes',
      'Otávio Lins',
      'Clara Bastos',
    ])
    expect(filterPeople(people, 'all', 'otavio').map((person) => person.name)).toEqual(['Otávio Lins'])
    expect(filterPeople(people, 'not_started', 'rita')).toEqual([])
    expect(formatDay('2026-12-14')).toBe('14/12/2026')
    expect(formatDay('soon')).toBe('soon')
  })

  it('shows the summary, the filters and one row per person with dates and certificate', () => {
    const html = inRouter(<TrainingProof data={trackPeopleExample} />)
    expect(html).toContain('<h1>Quem concluiu · Segurança</h1>')
    expect(html).toContain('3 de 9 concluíram')
    expect(html).toContain('4 em andamento')
    expect(html).toContain('2 não começaram')
    expect(html).toContain('Concluíram<b class="e-num">3</b>')
    expect(html).toContain('<th scope="col"><span class="lr-proof-th">LGPD concluída em')
    expect(html).toContain('<time dateTime="2026-12-14">14/12/2026</time>')
    expect(html).toContain('href="/tracks/security/people/person-rita-moraes/certificate"')
    expect(html).toContain('aria-label="Ver o certificado de Rita Moraes"')
    expect(html).toContain('<span class="e-num">22 de 28</span>')
    expect(html).toContain('href="/tracks/security"')
    expect(html).toContain('Baixar CSV</button>')
    const noPrivacy = inRouter(
      <TrainingProof
        data={{ ...trackPeopleExample, track: { ...trackPeopleExample.track, hasPrivacy: false } }}
      />,
    )
    expect(noPrivacy).not.toContain('LGPD concluída em')
    expect(html).not.toContain('Prazo:')
    const due = { ...trackPeopleExample, track: { ...trackPeopleExample.track, dueOn: '2027-01-08' } }
    expect(inRouter(<TrainingProof data={due} />)).toContain('Prazo: 8 de janeiro de 2027')
    const searched = inRouter(<TrainingProof data={trackPeopleExample} initialQuery="ninguém" />)
    expect(searched).toContain('Ninguém encontrado para &quot;ninguém&quot;.')
    expect(searched).toContain('role="status">Nenhuma pessoa encontrada</p>')
    const empty = inRouter(<TrainingProof data={{ ...trackPeopleExample, people: [] }} />)
    expect(empty).toContain('Ninguém nesta situação.')
    expect(empty).toContain('disabled="">')
  })

  it('gives leaders the way to their team and says the list is only theirs', () => {
    const mine = inRouter(<MyTracksView mine={mineExample} requestedId={null} team={teamExample} />)
    expect(mine).toContain('Seu time')
    expect(mine).toContain('href="/me/tracks/security/team"')
    expect(mine).toContain('3 de 5')
    expect(inRouter(<MyTracksView mine={mineExample} requestedId={null} />)).not.toContain('Seu time')
    const list = inRouter(<TrainingProof data={teamPeopleExample} />)
    expect(list).toContain('Só o seu time')
    expect(list).toContain('href="/me/tracks"')
    expect(list).toContain('href="/me/tracks/security/team/person-rita-moraes/certificate"')
  })

  it('exports the list as a spreadsheet file safe to open', () => {
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`)
    expect(csvCell('Silva, Ana')).toBe('"Silva, Ana"')
    expect(csvCell('-1')).toBe("'-1")
    const csv = trainingCsv(people.slice(0, 1), true)
    expect(csv.startsWith('﻿')).toBe(true)
    expect(csv.split('\r\n')).toEqual([
      '﻿Nome,E-mail,Situação,Lições feitas,Lições no total,LGPD concluída em,Trilha concluída em',
      'Rita Moraes,rita.moraes@example.com,Concluiu,28,28,2026-12-14,2026-12-14',
      '',
    ])
    expect(trainingCsv(people.slice(4, 5), false).split('\r\n')[1]).toBe(
      'Lívia Couto,livia.couto@example.com,Em andamento,15,28,',
    )
  })

  it('draws the certificate with the units, the date and a print button', () => {
    const html = inRouter(<CertificateArticle certificate={certificateExample} />)
    expect(html).toContain('aria-label="Certificado de conclusão de Rita Moraes"')
    expect(html).toContain('Colmeia · Empresa')
    expect(html).toContain('<h1 class="lr-cert-name">Rita Moraes</h1>')
    expect(html).toContain('concluiu a trilha Segurança, com 5 unidades:')
    expect(html).toContain('Dado é de gente<span class="lr-cert-tag">LGPD</span>')
    expect(html).toContain('<time dateTime="2026-12-14">14 de dezembro de 2026</time>')
    expect(
      inRouter(<CertificateArticle certificate={{ ...certificateExample, organization: null }} />),
    ).not.toContain('Colmeia ·')
    const view = inRouter(
      <CertificateView certificate={certificateExample} backTo="/tracks/security/people" />,
    )
    expect(view).toContain('href="/tracks/security/people"')
    expect(view).toContain('Imprimir ou salvar em PDF</button>')
    const pending = inRouter(<CertificatePending trackId="security" />)
    expect(pending).toContain('O certificado sai no fim da trilha')
    expect(pending).toContain('href="/me/tracks?track=security"')
  })

  it('links the overview, my finished track and the last lesson to the proof and the certificate', () => {
    const [security] = overviewExample
    if (!security) throw new Error('missing example')
    const overview = inRouter(<TrackView track={security} />)
    expect(overview).toContain('38 de 142 concluíram')
    expect(overview).toContain('href="/tracks/security/people"')
    expect(overview).toContain('Ver quem concluiu</a>')
    const leading = mineExample.tracks[1]
    const finished = { ...mineExample, tracks: [{ ...leading, completed: true }] }
    expect(inRouter(<MyTracksView mine={finished} requestedId={null} />)).toContain(
      'href="/me/tracks/leading-conversations/certificate"',
    )
    expect(inRouter(<MyTracksView mine={mineExample} requestedId={null} />)).not.toContain('/certificate')
    const end = inRouter(
      <LessonRunner
        view={lessonExample}
        initialSaving={{ status: 'done', done: { ...doneExample, trackCompleted: true, next: null } }}
      />,
    )
    expect(end).toContain('href="/me/tracks/security/certificate"')
    expect(renderSignedIn('/tracks/security/people', peopleTeam, [feature])).toContain('Quem concluiu')
  })
})
