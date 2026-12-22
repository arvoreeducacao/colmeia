import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { AssistantThread } from './assistant-page.js'
import { lessonExample, mineExample } from './example-data.js'
import { HintPanel } from './hint-panel.js'
import { MyTracksView } from './my-tracks-page.js'
import { SecurityQuestionsView } from './security-questions-page.js'

const inRouter = (node: React.ReactNode) => renderToStaticMarkup(<MemoryRouter>{node}</MemoryRouter>)

describe('security assistant', () => {
  it('greets by name and shows the verdict, what weighed and the report', () => {
    const html = inRouter(
      <AssistantThread
        name="Ana"
        busy
        turns={[
          { id: 0, from: 'you', text: 'É golpe?' },
          {
            id: 1,
            from: 'agent',
            answer: {
              reply: 'Não clique.',
              verdict: 'likely_scam',
              signals: ['tem link para clicar'],
              reported: false,
            },
          },
          {
            id: 2,
            from: 'agent',
            answer: { reply: 'Boa!', verdict: null, signals: [], reported: true },
          },
        ]}
      />,
    )
    expect(html).toContain('Oi, Ana.')
    expect(html).toContain('Provável golpe')
    expect(html).toContain('<li>tem link para clicar</li>')
    expect(html).toContain('Reporte registrado')
    expect(html).toContain('Conferindo a mensagem')
  })

  it('is one tab away from the security track only', () => {
    expect(inRouter(<MyTracksView mine={mineExample} requestedId="security" />)).toContain(
      'href="/me/tracks/security/assistant"',
    )
    expect(inRouter(<MyTracksView mine={mineExample} requestedId="leading-conversations" />)).not.toContain(
      '/assistant"',
    )
  })

  it('opens from the hint of a security lesson, in another tab', () => {
    const question = lessonExample.lesson.questions[0]
    const panel = (to: string | null) =>
      inRouter(
        <HintPanel
          question={question}
          framing="scam"
          contacts={lessonExample.contacts}
          assistantTo={to}
          initialOpen
        />,
      )
    expect(panel('/me/tracks/security/assistant')).toContain('target="_blank"')
    expect(panel(null)).not.toContain('Perguntar outra coisa ao agente')
  })

  it('lists the questions without a name and folds the long ones', () => {
    const html = inRouter(
      <SecurityQuestionsView
        questions={[
          { id: 'a', text: 'Me pediram a senha', verdict: 'suspicious', askedAt: '2026-12-22T15:00:00.000Z' },
          { id: 'b', text: 'x'.repeat(400), verdict: 'safe', askedAt: '2026-12-21T15:00:00.000Z' },
        ]}
      />,
    )
    expect(html).toContain('Me pediram a senha')
    expect(html).toContain('22/12, 12:00')
    expect(html).toContain('Ver inteira')
    expect(html).not.toContain('x'.repeat(300))
    expect(inRouter(<SecurityQuestionsView questions={[]} />)).toContain('Nenhuma pergunta ainda')
  })
})
