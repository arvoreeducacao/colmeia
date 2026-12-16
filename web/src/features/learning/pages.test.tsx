import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { renderSignedIn } from '../../app/test-render.js'
import { fixtureSession } from '../../session/fixture-session.js'
import type { Session } from '../../session/session.js'
import { type Answer, emptyAnswer, type LessonView } from './api.js'
import { checkExample, doneExample, lessonExample, mineExample, overviewExample } from './example-data.js'
import { feature } from './feature.js'
import { advance, judge, type LessonFlow, select, startFlow } from './lesson-flow.js'
import { LessonRunner } from './lesson-page.js'
import { MyTracksView } from './my-tracks-page.js'
import { TracksOverview } from './tracks-page.js'

const inRouter = (node: React.ReactNode) => renderToStaticMarkup(<MemoryRouter>{node}</MemoryRouter>)
const peopleTeam: Session = { ...fixtureSession, roles: ['employee', 'people_team'] }
const employee: Session = { ...fixtureSession, roles: ['employee'] }
const order = lessonExample.lesson.questions.map((question) => question.id)
const startAt = (id: string) => startFlow([id, ...order.filter((item) => item !== id)])
const answered = (flow: LessonFlow, id: string, answer: Answer) =>
  judge(select(flow, answer), checkExample(id, answer))
const run = (flow: LessonFlow, view: LessonView = lessonExample) =>
  inRouter(<LessonRunner view={view} initial={flow} />)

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
    expect(html).toContain('aria-label="64% concluído"')
    expect(html).toContain('aria-pressed="true"><span class="lr-track-title">Segurança</span>')
    expect(html).toContain('<h2 class="lr-unit-title">1 · E-mail que morde</h2>')
    expect(html).toContain('<h2 class="lr-unit-title">5 · Quando pedem, quando vaza</h2>')
    expect(html).toContain('<span class="lr-kind">apontar</span><span class="lr-cases">4 casos</span>')
    expect(html).toContain('<span class="lr-kind">troféu</span>')
    expect(html).toContain('<span class="lr-cases">1 caso</span>')
    expect(inRouter(<TracksOverview tracks={overviewExample.slice(2, 3)} />)).toContain(
      'Esta trilha ainda não tem lições.',
    )
    expect(inRouter(<TracksOverview tracks={[]} />)).toContain('Nenhuma trilha ainda')
  })

  it('draws my path with done, now and locked lessons, the streak and my other tracks', () => {
    const html = inRouter(<MyTracksView mine={mineExample} requestedId={null} />)
    expect(html).toContain('<h1 class="lr-band-title">Segurança</h1>')
    expect(html).toContain('Unidade 1 · E-mail que morde')
    expect(html).toContain('Unidade 5 · Quando pedem, quando vaza')
    expect(html).toContain('aria-label="Quem mandou de verdade, lição feita"')
    expect(html).toContain('href="/me/tracks/security/lessons/email-link"')
    expect(html).toContain('<span class="lr-node-label">Link e login falso</span>')
    expect(html).toContain('role="img" aria-label="Anexo perigoso, lição bloqueada"')
    expect(html).toContain('<p class="lr-big">6 dias</p>')
    expect(html).toContain('aria-label="1 de 2 lições"')
    expect(html).toContain('href="/me/tracks?track=leading-conversations"')
    expect(html).toContain('aria-current="true"')
    const leading = mineExample.tracks[1]
    const finished = {
      ...mineExample,
      tracks: [
        {
          ...leading,
          completed: true,
          done: 2,
          units: leading.units.map((unit) => ({
            ...unit,
            lessons: unit.lessons.map((lesson) => ({ ...lesson, state: 'done' as const })),
          })),
        },
      ],
    }
    const done = inRouter(<MyTracksView mine={finished} requestedId="leading-conversations" />)
    expect(done).toContain('<p class="lr-band-unit">Trilha concluída</p>')
    expect(done).toContain('lr-node lr-node-trophy lr-node-reached')
    expect(inRouter(<MyTracksView mine={{ ...mineExample, tracks: [] }} requestedId={null} />)).toContain(
      'Nenhuma trilha para você agora',
    )
  })

  it('asks scam or safe about an e-mail and shows the clues after the answer', () => {
    const fresh = inRouter(<LessonRunner view={lessonExample} />)
    expect(fresh).toContain('Golpe ou seguro?')
    expect(fresh).toContain(
      '<h1 class="lr-prompt" tabindex="-1">Chegou esse e-mail no seu trabalho. Dá para confiar?</h1>',
    )
    expect(fresh).toContain('financeiro@example-pagamentos.com')
    expect(fresh).not.toContain('pista 1')
    expect(fresh).toContain('aria-pressed="false" class="lr-judge-button lr-judge-safe"')
    expect(fresh).toContain('Golpe</button>')
    expect(fresh).toContain('aria-valuemax="4" aria-valuenow="0"')
    expect(fresh).toContain('0/4')
    expect(fresh).toContain('disabled="">Conferir</button>')
    expect(fresh).toContain('aria-expanded="false"')
    const picked = run(select(startFlow(order), { ...emptyAnswer, verdict: 'safe' }))
    expect(picked).toContain('aria-pressed="true" class="lr-judge-button lr-judge-safe lr-judge-on"')
    expect(picked).toContain('>Conferir</button>')
    expect(picked).not.toContain('disabled="">Conferir')
    const wrong = run(answered(startFlow(order), 'fake-invoice', { ...emptyAnswer, verdict: 'safe' }))
    expect(wrong).toContain('class="lr-foot lr-foot-wrong"')
    expect(wrong).toContain('Era golpe. Olha as pistas:')
    expect(wrong).toContain('<mark class="lr-mark lr-mark-danger">financeiro@example-pagamentos.com</mark>')
    expect(wrong).toContain('Prazo de poucas horas, para você agir sem pensar.')
    expect(wrong).toContain('Esta pergunta volta no fim da lição.')
    expect(wrong).toContain('>Entendi</button>')
    expect(wrong).not.toContain('Pedir uma dica')
  })

  it('lets the person point at the part of the message that gives the scam away', () => {
    const fresh = run(startAt('fake-login'))
    expect(fresh).toContain('Ache a pista')
    expect(fresh).toContain('Toque na parte que denuncia o risco.')
    expect(fresh).toContain(
      'class="lr-zone" aria-pressed="false">https://example.com.login-seguro.net</button>',
    )
    const picked = run(select(startAt('fake-login'), { ...emptyAnswer, zones: ['url'] }))
    expect(picked).toContain('class="lr-zone lr-zone-on" aria-pressed="true"')
    const right = run(answered(startAt('fake-login'), 'fake-login', { ...emptyAnswer, zones: ['url'] }))
    expect(right).toContain('class="lr-foot lr-foot-right"')
    expect(right).toContain('Isso! Achou a pista.')
    expect(right).toContain('>Continuar</button>')
  })

  it('shows the right option when the person picks a wrong one', () => {
    const wrong = run(answered(startAt('team-agenda'), 'team-agenda', { ...emptyAnswer, option: 0 }))
    expect(wrong).toContain('Escolha uma resposta')
    expect(wrong).toContain('lr-option lr-option-wrong')
    expect(wrong).toContain('lr-option lr-option-right')
    expect(wrong).toContain('<p class="lr-verdict-answer">O endereço depois do @</p>')
  })

  it('runs the inbox challenge: mark the scams, then see each one', () => {
    const marking = run(select(startAt('inbox-morning'), { ...emptyAnswer, items: ['bank'] }))
    expect(marking).toContain('Desafio')
    expect(marking).toContain('1 marcado como golpe')
    expect(marking).toMatch(
      /role="checkbox" aria-checked="true" class="e-toggle is-on lr-inbox-row lr-inbox-on/,
    )
    expect(marking).toContain('<span class="e-visually-hidden">SMS: </span>Banco')
    const none = run(startAt('inbox-morning'))
    expect(none).toContain('Nenhum marcado ainda')
    expect(none).not.toContain('disabled="">Conferir')
    const checked = run(
      answered(startAt('inbox-morning'), 'inbox-morning', { ...emptyAnswer, items: ['bank'] }),
    )
    expect(checked).toContain('Quase. Olha cada um:')
    expect(checked).toContain('Golpe. Você marcou certo.')
    expect(checked).toContain('Golpe. Faltou marcar.')
    expect(checked).toContain('lr-inbox-row lr-inbox-safe"')
    expect(checked).toContain('lr-inbox-row lr-inbox-scam lr-inbox-marked"')
  })

  it('ends the lesson with first-try score, streak, what comes next and the clues to review', () => {
    let flow = startFlow(['fake-invoice'])
    flow = advance(answered(flow, 'fake-invoice', { ...emptyAnswer, verdict: 'risky' }))
    const html = inRouter(
      <LessonRunner
        view={lessonExample}
        initial={flow}
        initialSaving={{ status: 'done', done: doneExample }}
      />,
    )
    expect(html).toContain('<h1 class="lr-finished-title">Lição concluída</h1>')
    expect(html).toContain('Falta 1 lição para o desafio do dia.')
    expect(html).toContain('<dd>100%</dd>')
    expect(html).toContain('<dd>7 dias</dd>')
    expect(html).toContain('href="/me/tracks/security/lessons/email-attachment"')
    expect(html).toContain('<summary>Rever as pistas da lição</summary>')
    expect(html).toContain(
      '<h2 class="lr-review-prompt">Chegou esse e-mail no seu trabalho. Dá para confiar?</h2>',
    )
    const trackDone = inRouter(
      <LessonRunner
        view={lessonExample}
        initialSaving={{ status: 'done', done: { ...doneExample, trackCompleted: true, next: null } }}
      />,
    )
    expect(trackDone).toContain('Você concluiu a trilha Segurança.')
    expect(trackDone).toContain('lr-finished-mark lr-finished-trophy')
    expect(trackDone).not.toContain('Próxima lição')
    expect(trackDone).not.toContain('Rever as pistas')
    const trophy = inRouter(
      <LessonRunner
        view={{ ...lessonExample, lesson: { ...lessonExample.lesson, kind: 'trophy' } }}
        initialSaving={{ status: 'done', done: doneExample }}
      />,
    )
    expect(trophy).toContain('Troféu conquistado')
    const failed = inRouter(<LessonRunner view={lessonExample} initialSaving={{ status: 'failed' }} />)
    expect(failed).toContain('role="alert">Não conseguimos salvar a lição.</p>')
  })
})
