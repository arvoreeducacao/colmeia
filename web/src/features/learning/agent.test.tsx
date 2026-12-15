import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../../api/fetch-json.js'
import { renderSignedIn } from '../../app/test-render.js'
import { fixtureSession } from '../../session/fixture-session.js'
import { type AgentAnswer, askAgent } from './agent-api.js'
import { answerBubble, ChatThread, errorText, quickDraft } from './agent-page.js'
import { fallbackReply, replyText } from './agent-reply.js'
import { mineExample } from './example-data.js'
import { feature } from './feature.js'
import { MyTracksView } from './my-tracks-page.js'

const answer = (overrides: Partial<AgentAnswer> = {}): AgentAnswer => ({
  verdict: 'likely_scam',
  signals: ['credential', 'link'],
  compromised: false,
  reply: null,
  reportEmail: 'seguranca@example.com',
  technical: null,
  ...overrides,
})

afterEach(() => vi.unstubAllGlobals())

describe('security agent screen', () => {
  it('opens at /me/security-agent with the greeting, the quick questions and the field', () => {
    const html = renderSignedIn('/me/security-agent', fixtureSession, [feature])
    expect(html).toContain('<h1>Agente de segurança</h1>')
    expect(html).toContain('Oi, Marta.')
    expect(html).toContain('Esse link é seguro?')
    expect(html).toContain('role="log"')
    expect(html).toContain('placeholder="Cole a mensagem ou faça uma pergunta"')
    expect(html).toContain('O agente não guarda o que você cola aqui.')
  })

  it('links the agent from my tracks', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <MyTracksView mine={mineExample} requestedId={null} />
      </MemoryRouter>,
    )
    expect(html).toContain('Recebeu algo estranho?')
    expect(html).toContain('href="/me/security-agent"')
  })

  it('writes the reply from the verdict and the signals when the model did not answer', () => {
    expect(fallbackReply(answer())).toBe(
      'Isso é provável golpe. Nunca digite senha ou dados a partir desta mensagem. Não clique no link; confira o domínio antes. Encaminhe esta mensagem para o time de segurança, no e-mail seguranca@example.com, e não responda até alguém verificar. Na dúvida, confirme pelo canal oficial que você já conhece.',
    )
    expect(fallbackReply(answer({ verdict: 'suspicious', signals: [], reportEmail: null }))).toContain(
      'pelo canal oficial da empresa',
    )
    const safe = fallbackReply(answer({ verdict: 'safe', signals: [] }))
    expect(safe).not.toContain('Encaminhe')
    expect(fallbackReply(answer({ compromised: true }))).toContain('troque a sua senha agora')
  })

  it('prefers the model reply and falls back on an empty one', () => {
    expect(replyText(answer({ reply: 'Não clique.' }))).toBe('Não clique.')
    expect(replyText(answer({ reply: '  ' }))).toContain('Isso é provável golpe.')
  })

  it('shows the verdict chip, the reply and the technical detail only when it comes', () => {
    const html = renderToStaticMarkup(
      <ChatThread
        pending
        bubbles={[
          { id: 1, from: 'you', text: 'golpe?' },
          answerBubble(2, answer({ reply: 'Não clique.', technical: { domains: ['x.net'], urls: 1 } })),
          answerBubble(3, answer({ verdict: 'safe', signals: [], reply: 'Tudo certo.' })),
        ]}
      />,
    )
    expect(html).toContain('Provável golpe')
    expect(html).toContain('Sem sinais claros')
    expect(html).toContain('Detalhe técnico')
    expect(html).toContain('Domínios: x.net')
    expect(html.match(/Detalhe técnico/g)).toHaveLength(1)
    expect(html).toContain('Conferindo')
  })

  it('starts the message with a quick question so the person pastes what they got below it', () => {
    expect(quickDraft('Esse link é seguro?', '')).toBe('Esse link é seguro?\n\n')
    expect(quickDraft('Esse link é seguro?', ' https://x.net ')).toBe('Esse link é seguro?\n\nhttps://x.net')
  })

  it('tells the person to wait when they ask too fast', () => {
    expect(errorText(new ApiError(429, '/x'))).toContain('Espere um minuto')
    expect(errorText(new Error('offline'))).toContain('Não consegui responder agora')
  })

  it('posts the text and reads the answer', async () => {
    const fetchMock = vi.fn(
      async () => new Response(JSON.stringify(answer({ reply: 'Ok.' })), { status: 200 }),
    )
    vi.stubGlobal('fetch', fetchMock)
    expect((await askAgent('oi')).reply).toBe('Ok.')
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/learning/agent/answer',
      expect.objectContaining({ method: 'POST', body: JSON.stringify({ text: 'oi' }) }),
    )
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{}', { status: 429 })),
    )
    await expect(askAgent('oi')).rejects.toMatchObject({ status: 429 })
  })
})
