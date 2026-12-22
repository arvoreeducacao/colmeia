import { Check, Play } from '@phosphor-icons/react'
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react'
import { type CodingOverview, codingApi, TrialRequestError } from './api.js'
import { BriefText } from './brief.js'
import { challengeCount, deadline, failureOf, setPlace } from './copy.js'
import { InterviewDate } from './countdown.js'
import { browserLocale, say, setLocale } from './i18n.js'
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
  const [read, setRead] = useState(prep.read)
  if (!prep.howWeWork && !prep.sections.length && !prep.practice) return null
  const done = overview.practice?.status === 'done'
  const readCount = prep.sections.filter((section) => read.includes(section.title)).length
  const mark = async (title: string, next: boolean) => {
    const before = read
    setFailure(null)
    setRead(next ? [...before, title] : before.filter((item) => item !== title))
    try {
      setRead((await codingApi.readSection(token, title, next)).read)
    } catch (error) {
      setRead(before)
      setFailure(failureOf(error))
    }
  }
  return (
    <section className="c-card">
      <h2>{say('Prepare-se', 'Get ready')}</h2>
      {prep.howWeWork ? <Brief text={prep.howWeWork} /> : null}
      {prep.sections.length ? (
        <p className="c-muted" role="status">
          {say(
            `${readCount} de ${prep.sections.length} seções lidas. O time vê o que você marcou e se você treinou.`,
            `${readCount} of ${prep.sections.length} sections read. The team sees what you marked and whether you practiced.`,
          )}
        </p>
      ) : null}
      {prep.sections.map((section, index) => (
        <div key={section.title} className="c-prep-section">
          <h3 id={`prep-${index}`}>{section.title}</h3>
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
          <button
            type="button"
            className="e-btn c-prep-read"
            aria-pressed={read.includes(section.title)}
            aria-describedby={`prep-${index}`}
            onClick={() => void mark(section.title, !read.includes(section.title))}
          >
            <Check size={14} weight="bold" aria-hidden="true" />
            {read.includes(section.title) ? say('Lida', 'Read') : say('Marcar como lida', 'Mark as read')}
          </button>
        </div>
      ))}
      {prep.practice ? (
        <>
          <h3>{say('Treino', 'Practice')}</h3>
          <p className="c-muted">
            {done
              ? say(
                  'Você já fez o treino. Quando quiser, comece a entrevista abaixo.',
                  'You already practiced. Start the interview below when you want.',
                )
              : prep.practice.free
                ? say(
                    `Antes da entrevista, você pode explorar o mesmo ambiente por ${prep.practice.minutes} minutos, com um projeto pequeno de exemplo. O treino não conta para a avaliação e vale uma vez.`,
                    `Before the interview you can explore the same environment for ${prep.practice.minutes} minutes, with a small sample project. Practice is not graded and you can do it once.`,
                  )
                : say(
                    `Antes da entrevista, você pode treinar por ${prep.practice.minutes} minutos no mesmo ambiente, com ${prep.practice.title}. O treino não conta para a avaliação e vale uma vez.`,
                    `Before the interview you can practice for ${prep.practice.minutes} minutes in the same environment, with ${prep.practice.title}. Practice is not graded and you can do it once.`,
                  )}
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
                {sending
                  ? say('Abrindo…', 'Opening…')
                  : overview.consented
                    ? say('Treinar agora', 'Practice now')
                    : say('Concordo e quero treinar', 'I agree, practice now')}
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
      <h3>{say('Como funciona', 'How it works')}</h3>
      <ul className="c-rules">
        {overview.set.total > 1 ? (
          <li>
            {say(
              `São ${challengeCount(overview.set.total)} em sequência (${overview.set.titles.join(', ')}), com ${overview.set.minutes} minutos para todos, contados a partir do momento em que o ambiente abrir. Ao entregar um, o próximo abre. Faça num computador, com tempo livre.`,
              `There are ${challengeCount(overview.set.total)} in a row (${overview.set.titles.join(', ')}), with ${overview.set.minutes} minutes for all of them, counted from the moment the environment opens. When you submit one, the next one opens. Use a computer and set the time aside.`,
            )}
          </li>
        ) : (
          <li>
            {say(
              `Você terá ${overview.challenge.durationMinutes} minutos, contados a partir do momento em que o ambiente abrir. Faça num computador, com tempo livre.`,
              `You have ${overview.challenge.durationMinutes} minutes, counted from the moment the environment opens. Use a computer and set the time aside.`,
            )}
          </li>
        )}
        <li>
          {say(
            'Você recebe um ambiente só seu, com o Claude Code já aberto, editor de arquivos, testes e navegador. Usar a IA é esperado: avaliamos o resultado e como você conduz o trabalho.',
            'You get your own environment, with Claude Code already open, a file editor, tests and a browser. Using AI is expected: we look at the result and at how you steer the work.',
          )}
        </li>
        <li>
          {say(
            'Quando terminar, clique em Entregar. Se o tempo acabar, entregamos o que estiver pronto.',
            'When you finish, press Submit. If the time runs out, we submit what is ready.',
          )}
        </li>
        <li>
          {say(
            'Guardamos o código entregue e as mensagens que você manda para a IA. Só o time de Gente e a liderança da vaga leem, para avaliar esta etapa.',
            'We keep the code you submit and the messages you send to the AI. Only the People team and the hiring manager read them, to review this step.',
          )}
        </li>
      </ul>
      {retry ? (
        <p className="c-alert" role="alert">
          {say(
            'O ambiente teve um problema do nosso lado e a tentativa anterior não valeu. Você pode começar de novo.',
            'The environment had a problem on our side and the previous attempt did not count. You can start again.',
          )}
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
          {sending
            ? say('Preparando…', 'Getting ready…')
            : overview.consented
              ? say('Começar agora', 'Start now')
              : say('Concordo e quero começar', 'I agree, start now')}
        </button>
      </div>
    </section>
  )
}

export function CodingPage({ token }: { token: string }) {
  const [load, setLoad] = useState<Load>(() => {
    setLocale(browserLocale(navigator.languages))
    return { state: 'loading' }
  })

  const flushSetup = useRef<(() => Promise<void>) | null>(null)

  const refresh = useCallback(async () => {
    try {
      const overview = await codingApi.overview(token)
      setLocale(overview.locale)
      document.title = say('Entrevista de código', 'Coding interview')
      setLoad({ state: 'ready', overview })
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
  const opening = status ? overview?.attempt : overview?.practice
  const restarting = opening?.status === 'starting' && opening.restartedAt !== null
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
          {say('Carregando…', 'Loading…')}
        </p>
      </Shell>
    )
  }
  if (load.state !== 'ready' || !overview) {
    return (
      <Shell>
        <section className="c-card">
          <h1>
            {load.state === 'gone'
              ? say('Este link não vale mais', 'This link is no longer valid')
              : say('A página não carregou', 'The page did not load')}
          </h1>
          <p className="c-muted">
            {load.state === 'gone'
              ? say(
                  'O prazo acabou ou esta etapa já foi concluída. Se achar que é um engano, responda à mensagem que trouxe o link.',
                  'The deadline passed or this step is already done. If you think this is a mistake, reply to the message that brought the link.',
                )
              : say(
                  'Confira a internet e recarregue a página.',
                  'Check your connection and reload the page.',
                )}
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
        <h1>
          {say(
            `Oi, ${overview.firstName}! Esta é a entrevista de código.`,
            `Hi, ${overview.firstName}! This is the coding interview.`,
          )}
        </h1>
        {overview.canStart && !overview.scheduledAt ? (
          <p className="c-muted">
            {say(`Comece até ${deadline(overview.expiresAt)}.`, `Start by ${deadline(overview.expiresAt)}.`)}
          </p>
        ) : null}
      </header>
      {overview.finished || status === 'done' ? (
        <section className="c-card">
          <h2>{say('Pronto, você terminou esta etapa', 'Done, you finished this step')}</h2>
          <p className="c-muted">
            {say(
              'O time vai avaliar a sua entrega e te avisa do próximo passo pela mesma conversa.',
              'The team will review your work and tell you the next step in the same conversation.',
            )}
          </p>
        </section>
      ) : status === 'grading' ? (
        <section className="c-card">
          <h2>{say('Recebemos a sua entrega', 'We got your work')}</h2>
          <p className="c-muted" aria-live="polite">
            {say(
              'Estamos rodando os testes e avaliando. Pode fechar esta página: o time te avisa do próximo passo.',
              'We are running the tests and reviewing it. You can close this page: the team will tell you the next step.',
            )}
          </p>
        </section>
      ) : restarting ? (
        <section className="c-card">
          <h2>{say('O seu ambiente está reiniciando', 'Your environment is restarting')}</h2>
          <p className="c-muted" aria-live="polite" aria-busy="true">
            {say(
              'Os seus arquivos estão salvos. Isso leva até dois minutos, e o seu tempo fica parado até o ambiente abrir.',
              'Your files are safe. This takes up to two minutes, and your time stops until the environment opens.',
            )}
          </p>
        </section>
      ) : practiceStatus === 'starting' && !status ? (
        <section className="c-card">
          <h2>{say('Preparando o treino', 'Getting the practice ready')}</h2>
          <p className="c-muted" aria-live="polite" aria-busy="true">
            {say(
              'Isso leva até dois minutos. O tempo do treino só começa a contar quando o ambiente abrir.',
              'This takes up to two minutes. The practice time only starts when the environment opens.',
            )}
          </p>
        </section>
      ) : status === 'starting' ? (
        <section className="c-card">
          <h2>
            {overview.set.position > 0
              ? `${say('Abrindo o', 'Opening')} ${setPlace(overview.set.position, overview.set.total).toLowerCase()}: ${overview.challenge.title}`
              : say('Preparando o seu ambiente', 'Getting your environment ready')}
          </h2>
          <p className="c-muted" aria-live="polite" aria-busy="true">
            {overview.set.position > 0
              ? say(
                  'Recebemos a entrega anterior. Isso leva até dois minutos, e o seu tempo fica parado até o ambiente abrir.',
                  'We got your previous challenge. This takes up to two minutes, and your time stops until the environment opens.',
                )
              : say(
                  'Isso leva até dois minutos. O seu tempo só começa a contar de verdade quando o ambiente abrir.',
                  'This takes up to two minutes. Your time only starts when the environment opens.',
                )}
          </p>
        </section>
      ) : overview.canStart ? (
        <>
          {overview.scheduledAt && !overview.attempt ? <InterviewDate at={overview.scheduledAt} /> : null}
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
          <h2>{say('Esta etapa não pode começar agora', 'This step cannot start right now')}</h2>
          <p className="c-muted">
            {say(
              'Responda à mensagem que trouxe o link e o time te ajuda.',
              'Reply to the message that brought the link and the team will help you.',
            )}
          </p>
        </section>
      )}
    </Shell>
  )
}
