import { readFileSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { renderSignedIn } from '../../app/test-render.js'
import { fixtureSession } from '../../session/fixture-session.js'
import type { Session } from '../../session/session.js'
import { type Answer, emptyAnswer, type LessonView } from './api.js'
import {
  checkExample,
  doneExample,
  lessonExample,
  mineExample,
  overviewExample,
  teamExample,
  trackTypesExample,
} from './example-data.js'
import { feature } from './feature.js'
import { advance, judge, type LessonFlow, select, startFlow } from './lesson-flow.js'
import { LessonRunner } from './lesson-page.js'
import { MyTracksHome, MyTracksView, trackRoute } from './my-tracks-page.js'
import { overviewSummary, TracksOverview, TrackView } from './tracks-page.js'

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

  it('opens the managed page of a track only to who manages it, so an old link leads to the own track', () => {
    const managed = renderSignedIn('/tracks/security', peopleTeam, [feature])
    expect(managed).toContain('Voltar às trilhas')
    const own = renderSignedIn('/tracks/security', employee, [feature])
    expect(own).not.toContain('Voltar às trilhas')
    expect(trackRoute('security')).toBe('/me/tracks?track=security')
  })

  it('groups the tracks by type, with who takes them and how many finished', () => {
    const html = inRouter(<TracksOverview tracks={overviewExample} types={trackTypesExample} />)
    expect(html.indexOf('id="lr-type-onboarding"')).toBeLessThan(html.indexOf('id="lr-type-development"'))
    expect(html).not.toContain('id="lr-type-r3_meetings"')
    expect(html).toContain('Reuniões de R3<b class="e-num">0</b>')
    expect(html).toContain('Desenvolvimento<b class="e-num">3</b>')
    expect(html).toContain('href="/tracks/security"')
    expect(html).toContain('Obrigatória · 28 lições')
    expect(html).toContain('38 de 142 concluíram')
    expect(html).toContain('Todo mundo')
    expect(html).toContain('Envios rodando')
    expect(overviewSummary(overviewExample)).toBe('5 trilhas, 1 obrigatória.')
    expect(inRouter(<TracksOverview tracks={[]} types={trackTypesExample} />)).toContain(
      'Nenhuma trilha ainda',
    )
  })

  it('filters by type and by name, from the address', () => {
    const at = (path: string) =>
      renderToStaticMarkup(
        <MemoryRouter initialEntries={[path]}>
          <TracksOverview tracks={overviewExample} types={trackTypesExample} />
        </MemoryRouter>,
      )
    expect(at('/tracks?type=onboarding')).toContain('Boas-vindas')
    expect(at('/tracks?type=onboarding')).not.toContain('href="/tracks/security"')
    expect(at('/tracks?type=r3_meetings')).toContain('Nenhuma trilha deste tipo ainda.')
    expect(at('/tracks?q=seguranca')).toContain('href="/tracks/security"')
    expect(at('/tracks?q=seguranca')).not.toContain('Boas-vindas')
    expect(at('/tracks?q=nada')).toContain('Nenhuma trilha encontrada para &quot;nada&quot;.')
  })

  it('opens one track with its units and its type', () => {
    const [security, , welcome] = overviewExample
    if (!security || !welcome) throw new Error('missing examples')
    const html = inRouter(<TrackView track={security} typeName="Desenvolvimento" />)
    expect(html).toContain('<p class="e-model-eyebrow">Desenvolvimento</p>')
    expect(html).toContain('142 pessoas · obrigatória · 64% concluído')
    expect(html).toContain('<h3 class="lr-unit-title">1 · E-mail que morde</h3>')
    expect(html).toContain('<h3 class="lr-unit-title">5 · Quando pedem, quando vaza</h3>')
    expect(html).toContain('<span class="lr-kind">apontar</span><span class="lr-cases">4 casos</span>')
    expect(html).toContain('<span class="lr-kind">troféu</span>')
    expect(html).toContain('<span class="lr-cases">1 caso</span>')
    expect(inRouter(<TrackView track={welcome} />)).toContain('Esta trilha ainda não tem lições.')
  })

  it('shows my tracks by type, with the lesson to go on with', () => {
    const html = inRouter(<MyTracksHome mine={mineExample} team={teamExample} />)
    expect(html).toContain('Você tem 1 trilha obrigatória para concluir.')
    expect(html).toContain('Segurança, 2 de 28 lições feitas')
    expect(html).toContain('href="/me/tracks/security/lessons/email-link"')
    expect(html).toContain('>Continuar</a>')
    expect(html).toContain('id="lr-mine-development"')
    expect(html).toContain('id="lr-mine-onboarding"')
    expect(html).not.toContain('id="lr-mine-r3_meetings"')
    expect(html).toContain('Em andamento')
    expect(html).toContain('6 dias')
    expect(html).toContain('Seu time')
    const [track] = mineExample.tracks
    if (!track) throw new Error('missing example')
    const dated = { ...track, dueOn: '2027-01-08' }
    const due = 'Prazo: 8 de janeiro de 2027'
    expect(html).not.toContain('Prazo:')
    expect(inRouter(<MyTracksHome mine={{ ...mineExample, tracks: [dated] }} />)).toContain(due)
    expect(
      inRouter(<MyTracksHome mine={{ ...mineExample, tracks: [{ ...dated, completed: true }] }} />),
    ).not.toContain(due)
    const done = inRouter(
      <MyTracksHome
        mine={{
          ...mineExample,
          waiting: 0,
          current: null,
          tracks: [{ ...track, completed: true, completedOn: '2027-01-12' }],
        }}
      />,
    )
    expect(done).toContain('Concluída em 12 de janeiro')
    expect(done).toContain('Você está em dia com as trilhas obrigatórias.')
    expect(done).not.toContain('Continuar')
    expect(inRouter(<MyTracksHome mine={{ ...mineExample, current: null, tracks: [] }} />)).toContain(
      'Nenhuma trilha para você agora',
    )
  })

  it('draws my path with done, now and locked lessons, the streak and my other tracks', () => {
    const html = inRouter(<MyTracksView mine={mineExample} requestedId={null} />)
    expect(html).toContain('A Colmeia registra o tempo que você passa em cada conteúdo.')
    expect(html).toContain('<h1 class="lr-band-title">Segurança</h1>')
    expect(html).toContain('Unidade 1 · E-mail que morde')
    expect(html).toContain('Unidade 5 · Quando pedem, quando vaza')
    expect(html).toContain('aria-label="Quem mandou de verdade, lição feita"')
    expect(html).toContain('href="/me/tracks/security/lessons/email-link"')
    expect(html).toContain('<span class="lr-node-label">Link e login falso</span>')
    expect(html).toContain('role="img" aria-label="Anexo perigoso, lição bloqueada"')
    expect(html).toContain('<b>6</b><span>dias seguidos</span>')
    expect(html).toContain('<b>120</b><span>pontos</span>')
    expect(html).toContain('<b>1</b><span>isca mordida</span>')
    expect(html).toContain('Reportou · +50 pontos')
    expect(html).toContain('2 de 6 feitas')
    expect(html).toContain('<b>Link e login falso.</b> Antes de clicar, veja para onde o link leva.')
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
    expect(done).toContain('<p class="lr-big">6 dias</p>')
    expect(done).not.toContain('Suas iscas')
    expect(done).toContain('<p class="lr-band-unit">Trilha concluída</p>')
    expect(done).toContain('lr-node lr-node-trophy lr-node-reached')
    expect(inRouter(<MyTracksView mine={{ ...mineExample, tracks: [] }} requestedId={null} />)).toContain(
      'Nenhuma trilha para você agora',
    )
  })

  it('shows the five hearts, warns on the last one and offers to start over', () => {
    expect(inRouter(<LessonRunner view={lessonExample} />)).toContain('role="img" aria-label="5 corações"')
    expect(inRouter(<LessonRunner view={{ ...lessonExample, lives: null }} />)).not.toContain('lr-lives')
    const wrong = judge(startFlow(order, 1), { ...checkExample('fake-invoice', emptyAnswer), correct: false })
    const last = inRouter(<LessonRunner view={lessonExample} initial={wrong} />)
    expect(last).toContain('Esse era o último coração.')
    expect(last).not.toContain('Esta pergunta volta no fim da lição.')
    const out = inRouter(<LessonRunner view={lessonExample} initial={advance(wrong)} />)
    expect(out).toContain('Acabaram os corações')
    expect(out).toContain('Refazer a lição</button>')
    expect(out).toContain('href="/me/tracks?track=security"')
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

  it('shows which parts of the message are picked', () => {
    const css = readFileSync(new URL('./learning.css', import.meta.url), 'utf8')
    const picked = css.indexOf('\n.lr-zone-on,')
    expect(picked).toBeGreaterThan(css.indexOf('\n.lr-zone {'))
    expect(picked).toBeGreaterThan(css.indexOf('\n.lr-zone:hover {'))
    expect(css.slice(picked, css.indexOf('}', picked))).toContain('border-style: solid;')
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
