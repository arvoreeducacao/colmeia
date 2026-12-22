import { Play } from '@phosphor-icons/react'
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react'
import { type CodingOverview, codingApi, TrialRequestError } from './api.js'
import { BriefText } from './brief.js'
import { challengeCount, deadline, failureOf, setPlace } from './copy.js'
import { BringSetup } from './setup/bring-setup.js'
import { Workspace } from './workspace/workspace.js'

type Load =
  { state: 'loading' } | { state: 'gone' } | { state: 'error' } | { state: 'ready'; overview: CodingOverview }

function Shell({ children }: { children: ReactNode }) {
  return (
    <main className="c-page">
      <div className="c-column">{children}</div>
    </main>
  )
}

function Brief({ text, titled }: { text: string; titled?: boolean }) {
  return (
    <div className="c-brief">
      <BriefText text={text} titled={titled} />
    </div>
  )
}

function Prep({
  overview,
  token,
  onPractice,
}: {
  overview: CodingOverview
  token: string
  onPractice: () => Promise<void>
}) {
  const [sending, setSending] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const { prep } = overview
  if (!prep.howWeWork && !prep.sections.length && !prep.practice) return null
  const done = overview.practice?.status === 'done'
  return (
    <section className="c-card">
      <h2>Prepare-se</h2>
      {prep.howWeWork ? <Brief text={prep.howWeWork} /> : null}
      {prep.sections.map((section) => (
        <div key={section.title} className="c-prep-section">
          <h3>{section.title}</h3>
          {section.body ? <Brief text={section.body} /> : null}
          {section.links.length ? (
            <ul className="c-rules">
              {section.links.map((link) => (
                <li key={link.url}>
                  <a href={link.url} target="_blank" rel="noreferrer noopener">
                    {link.title}
                  </a>
                  {link.why ? ` · ${link.why}` : ''}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ))}
      {prep.practice ? (
        <>
          <h3>Treino</h3>
          <p className="c-muted">
            {done
              ? 'Você já fez o treino. Quando quiser, comece a entrevista abaixo.'
              : prep.practice.free
                ? `Antes da entrevista, você pode explorar o mesmo ambiente por ${prep.practice.minutes} minutos, com um projeto pequeno de exemplo. O treino não conta para a avaliação e vale uma vez.`
                : `Antes da entrevista, você pode treinar por ${prep.practice.minutes} minutos no mesmo ambiente, com ${prep.practice.title}. O treino não conta para a avaliação e vale uma vez.`}
          </p>
          {failure ? (
            <p className="c-alert" role="alert">
              {failure}
            </p>
          ) : null}
          {overview.canPractice || (!overview.consented && !done && !overview.attempt) ? (
            <div className="c-actions">
              <button
                type="button"
                className="e-btn"
                disabled={sending}
                onClick={async () => {
                  setSending(true)
                  setFailure(null)
                  try {
                    if (!overview.consented) await codingApi.consent(token)
                    await onPractice()
                  } catch (error) {
                    setFailure(failureOf(error))
                  }
                  setSending(false)
                }}
              >
                <Play size={16} />
                {sending ? 'Abrindo…' : overview.consented ? 'Treinar agora' : 'Concordo e quero treinar'}
              </button>
            </div>
          ) : null}
        </>
      ) : null}
    </section>
  )
}

function Intro({
  overview,
  onStart,
  token,
}: {
  overview: CodingOverview
  onStart: () => Promise<void>
  token: string
}) {
  const [sending, setSending] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const retry = overview.attempt?.failed === true
  return (
    <section className="c-card">
      <h2>{overview.challenge.title}</h2>
      <Brief text={overview.challenge.brief} titled />
      <h3>Como funciona</h3>
      <ul className="c-rules">
        {overview.set.total > 1 ? (
          <li>
            São {challengeCount(overview.set.total)} em sequência ({overview.set.titles.join(', ')}), com{' '}
            {overview.set.minutes} minutos para todos, contados a partir do momento em que o ambiente abrir.
            Ao entregar um, o próximo abre. Faça num computador, com tempo livre.
          </li>
        ) : (
          <li>
            Você terá {overview.challenge.durationMinutes} minutos, contados a partir do momento em que o
            ambiente abrir. Faça num computador, com tempo livre.
          </li>
        )}
        <li>
          Você recebe um ambiente só seu, com o Claude Code já aberto, editor de arquivos, testes e navegador.
          Usar a IA é esperado: avaliamos o resultado e como você conduz o trabalho.
        </li>
        <li>Quando terminar, clique em Entregar. Se o tempo acabar, entregamos o que estiver pronto.</li>
        <li>
          Guardamos o código entregue e as mensagens que você manda para a IA. Só o time de Gente e a
          liderança da vaga leem, para avaliar esta etapa.
        </li>
      </ul>
      {retry ? (
        <p className="c-alert" role="alert">
          O ambiente teve um problema do nosso lado e a tentativa anterior não valeu. Você pode começar de
          novo.
        </p>
      ) : null}
      {failure ? (
        <p className="c-alert" role="alert">
          {failure}
        </p>
      ) : null}
      <div className="c-actions">
        <button
          type="button"
          className="e-btn e-btn-primary e-btn-lg"
          disabled={sending}
          onClick={async () => {
            setSending(true)
            setFailure(null)
            try {
              if (!overview.consented) await codingApi.consent(token)
              await onStart()
            } catch (error) {
              setFailure(failureOf(error))
            }
            setSending(false)
          }}
        >
          <Play size={18} />
          {sending ? 'Preparando…' : overview.consented ? 'Começar agora' : 'Concordo e quero começar'}
        </button>
      </div>
    </section>
  )
}

export function CodingPage({ token }: { token: string }) {
  const [load, setLoad] = useState<Load>({ state: 'loading' })

  const flushSetup = useRef<(() => Promise<void>) | null>(null)

  const refresh = useCallback(async () => {
    try {
      setLoad({ state: 'ready', overview: await codingApi.overview(token) })
    } catch (error) {
      setLoad({ state: error instanceof TrialRequestError && error.status === 404 ? 'gone' : 'error' })
    }
  }, [token])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const overview = load.state === 'ready' ? load.overview : null
  const status = overview?.attempt?.status
  const practiceStatus = overview?.practice?.status
  const waiting = status === 'starting' || status === 'grading' || practiceStatus === 'starting'
  const live = status === 'running' || practiceStatus === 'running'
  useEffect(() => {
    if (!waiting && !live) return
    const timer = setInterval(() => void refresh(), waiting ? 3000 : 5000)
    return () => clearInterval(timer)
  }, [refresh, waiting, live])

  if (load.state === 'loading') {
    return (
      <Shell>
        <p className="c-muted" aria-busy="true">
          Carregando…
        </p>
      </Shell>
    )
  }
  if (load.state !== 'ready' || !overview) {
    return (
      <Shell>
        <section className="c-card">
          <h1>{load.state === 'gone' ? 'Este link não vale mais' : 'A página não carregou'}</h1>
          <p className="c-muted">
            {load.state === 'gone'
              ? 'O prazo acabou ou esta etapa já foi concluída. Se achar que é um engano, responda à mensagem que trouxe o link.'
              : 'Confira a internet e recarregue a página.'}
          </p>
        </section>
      </Shell>
    )
  }

  if (practiceStatus === 'running' && !status) {
    return (
      <Workspace
        key={overview.workspace?.id}
        token={token}
        overview={overview}
        practice
        onSubmit={async () => {
          await codingApi.endPractice(token)
          await refresh()
        }}
      />
    )
  }

  if (status === 'running' && !overview.finished) {
    return (
      <Workspace
        key={overview.workspace?.id}
        token={token}
        overview={overview}
        onSubmit={async () => {
          await codingApi.submit(token)
          await refresh()
        }}
      />
    )
  }

  return (
    <Shell>
      <header className="c-head">
        <p className="c-eyebrow">{overview.openingTitle}</p>
        <h1>Oi, {overview.firstName}! Esta é a entrevista de código.</h1>
        {overview.canStart ? <p className="c-muted">Comece até {deadline(overview.expiresAt)}.</p> : null}
      </header>
      {overview.finished || status === 'done' ? (
        <section className="c-card">
          <h2>Pronto, você terminou esta etapa</h2>
          <p className="c-muted">
            O time vai avaliar a sua entrega e te avisa do próximo passo pela mesma conversa.
          </p>
        </section>
      ) : status === 'grading' ? (
        <section className="c-card">
          <h2>Recebemos a sua entrega</h2>
          <p className="c-muted" aria-live="polite">
            Estamos rodando os testes e avaliando. Pode fechar esta página: o time te avisa do próximo passo.
          </p>
        </section>
      ) : practiceStatus === 'starting' && !status ? (
        <section className="c-card">
          <h2>Preparando o treino</h2>
          <p className="c-muted" aria-live="polite" aria-busy="true">
            Isso leva até dois minutos. O tempo do treino só começa a contar quando o ambiente abrir.
          </p>
        </section>
      ) : status === 'starting' ? (
        <section className="c-card">
          <h2>
            {overview.set.position > 0
              ? `Abrindo o ${setPlace(overview.set.position, overview.set.total).toLowerCase()}: ${overview.challenge.title}`
              : 'Preparando o seu ambiente'}
          </h2>
          <p className="c-muted" aria-live="polite" aria-busy="true">
            {overview.set.position > 0
              ? 'Recebemos a entrega anterior. Isso leva até dois minutos, e o seu tempo fica parado até o ambiente abrir.'
              : 'Isso leva até dois minutos. O seu tempo só começa a contar de verdade quando o ambiente abrir.'}
          </p>
        </section>
      ) : overview.canStart ? (
        <>
          <Prep
            overview={overview}
            token={token}
            onPractice={async () => {
              await flushSetup.current?.()
              await codingApi.practice(token)
              await refresh()
            }}
          />
          <BringSetup token={token} practice={overview.prep.practice !== null} flush={flushSetup} />
          <Intro
            overview={overview}
            token={token}
            onStart={async () => {
              await flushSetup.current?.()
              await codingApi.start(token)
              await refresh()
            }}
          />
        </>
      ) : (
        <section className="c-card">
          <h2>Esta etapa não pode começar agora</h2>
          <p className="c-muted">Responda à mensagem que trouxe o link e o time te ajuda.</p>
        </section>
      )}
    </Shell>
  )
}
