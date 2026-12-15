import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { renderSignedIn } from '../../app/test-render.js'
import { fixtureSession } from '../../session/fixture-session.js'
import type { Session } from '../../session/session.js'
import { doneExample, lessonExample, mineExample, overviewExample } from './example-data.js'
import { feature } from './feature.js'
import { judge, pick, startFlow } from './lesson-flow.js'
import { LessonRunner } from './lesson-page.js'
import { MyTracksView } from './my-tracks-page.js'
import { TracksOverview } from './tracks-page.js'

const inRouter = (node: React.ReactNode) => renderToStaticMarkup(<MemoryRouter>{node}</MemoryRouter>)
const peopleTeam: Session = { ...fixtureSession, roles: ['employee', 'people_team'] }
const employee: Session = { ...fixtureSession, roles: ['employee'] }

describe('learning pages', () => {
  it('shows the overview only to the people team and my tracks to everyone', () => {
    const html = renderSignedIn('/tracks', peopleTeam, [feature])
    expect(html).toContain('<h1>Trilhas</h1>')
    expect(html).toContain('href="/tracks"')
    const mine = renderSignedIn('/me/tracks', employee, [feature])
    expect(mine).not.toContain('href="/tracks"')
    expect(mine).toContain('href="/me/tracks"')
  })

  it('lists the tracks with audience and progress, and the units of the chosen one', () => {
    const html = inRouter(<TracksOverview tracks={overviewExample} />)
    expect(html).toContain('<span class="lr-track-meta">142 pessoas · obrigatória</span>')
    expect(html).toContain('<span class="lr-track-meta">12 lideranças</span>')
    expect(html).toContain('aria-label="71% concluído"')
    expect(html).toContain('aria-pressed="true"><span class="lr-track-title">Segurança</span>')
    const security = html
    expect(security).toContain('<h2 class="lr-unit-title">1 · E-mail falso</h2>')
    expect(security).toContain('<span class="lr-kind">apontar</span><span class="lr-cases">4 casos</span>')
    expect(security).toContain('<span class="lr-cases">1 caso</span>')
    expect(inRouter(<TracksOverview tracks={overviewExample.slice(0, 1)} />)).toContain(
      'Esta trilha ainda não tem lições.',
    )
    expect(inRouter(<TracksOverview tracks={[]} />)).toContain('Nenhuma trilha ainda')
  })

  it('draws my path with done, now and locked lessons, the streak and my other tracks', () => {
    const html = inRouter(<MyTracksView mine={mineExample} requestedId={null} />)
    expect(html).toContain('<h1 class="lr-band-title">Liderar conversas</h1>')
    expect(html).toContain('Unidade 2 · Feedback')
    expect(html).toContain('aria-label="Perguntar antes de responder, lição feita"')
    expect(html).toContain('href="/me/tracks/leading-conversations/lessons/hard-feedback"')
    expect(html).toContain('<span class="lr-node-label">Dar um feedback difícil</span>')
    expect(html).toContain('role="img" aria-label="Elogio específico, lição bloqueada"')
    expect(html).toContain('<p class="lr-big">6 dias</p>')
    expect(html).toContain('aria-label="7 de 7 lições"')
    expect(html).toContain('href="/me/tracks?track=security"')
    expect(html).toContain('aria-current="true"')
    const done = inRouter(<MyTracksView mine={mineExample} requestedId="security" />)
    expect(done).toContain('<p class="lr-band-unit">Trilha concluída</p>')
    expect(done).toContain('lr-node lr-node-trophy lr-node-reached')
    expect(inRouter(<MyTracksView mine={{ ...mineExample, tracks: [] }} requestedId={null} />)).toContain(
      'Nenhuma trilha para você agora',
    )
  })

  it('runs a conversation lesson: message, options and the verdict', () => {
    const fresh = inRouter(<LessonRunner view={lessonExample} />)
    expect(fresh).toContain('<h1 class="lr-prompt">O que você responde?</h1>')
    expect(fresh).toContain('Achei injusto você falar da minha meta na frente do time.')
    expect(fresh).toContain('aria-valuemax="3" aria-valuenow="0"')
    expect(fresh).toContain('0/3')
    expect(fresh).toContain('disabled="">Conferir</button>')
    const flow = judge(pick(startFlow(['in-public', 'recognition', 'deadline']), 'dismiss'), {
      correct: false,
      feedback: 'Reconhecer o erro abre espaço para ouvir.',
      rightOptionIds: ['own-it'],
    })
    const wrong = inRouter(<LessonRunner view={lessonExample} initial={flow} />)
    expect(wrong).toContain('class="lr-foot lr-foot-wrong"')
    expect(wrong).toContain('lr-option lr-option-wrong')
    expect(wrong).toContain('lr-option lr-option-right')
    expect(wrong).toContain('Resposta certa: Você tem razão. Vamos falar disso a sós agora?')
    expect(wrong).toContain('Esta pergunta volta no fim da lição.')
    expect(wrong).toContain('>Continuar</button>')
  })

  it('ends the lesson with the streak and the next lesson', () => {
    const html = inRouter(
      <LessonRunner view={lessonExample} initialSaving={{ status: 'done', done: doneExample }} />,
    )
    expect(html).toContain('<h1 class="lr-finished-title">Lição concluída</h1>')
    expect(html).toContain('Sequência de 7 dias')
    expect(html).toContain('href="/me/tracks/leading-conversations/lessons/praise"')
    const trackDone = inRouter(
      <LessonRunner
        view={lessonExample}
        initialSaving={{ status: 'done', done: { ...doneExample, trackCompleted: true, next: null } }}
      />,
    )
    expect(trackDone).toContain('Você concluiu a trilha Liderar conversas.')
    expect(trackDone).not.toContain('Próxima lição')
    const failed = inRouter(<LessonRunner view={lessonExample} initialSaving={{ status: 'failed' }} />)
    expect(failed).toContain('role="alert">Não conseguimos salvar a lição.</p>')
  })
})
