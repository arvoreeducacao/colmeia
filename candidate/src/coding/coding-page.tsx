import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react'
import { type CodingOverview, codingApi, type PrepMark, TrialRequestError } from '../api.js'
import { setPlace } from '../copy.js'
import { browserLocale, say, setLocale } from '../i18n.js'
import { broughtItems, setupShown, useCandidateSetup } from '../setup/bring-setup.js'
import { Workspace } from '../workspace/workspace.js'
import './coding.css'
import { End } from './end.js'
import { Landing } from './landing.js'
import { Prep } from './prep.js'
import { CodingShell, Notice } from './shell.js'
import {
  type CodingView,
  firstOpenStep,
  prepPercent,
  prepSteps,
  type StepId,
  urlOfView,
  viewFromUrl,
} from './steps.js'

type Load =
  | { state: 'loading' }
  | { state: 'gone' }
  | { state: 'in_use' }
  | { state: 'error' }
  | { state: 'ready'; overview: CodingOverview }

function useView() {
  const [view, setView] = useState<CodingView>(() => viewFromUrl(new URL(window.location.href)))
  useEffect(() => {
    const sync = () => setView(viewFromUrl(new URL(window.location.href)))
    window.addEventListener('popstate', sync)
    return () => window.removeEventListener('popstate', sync)
  }, [])
  const open = (next: CodingView) => {
    window.history.pushState(null, '', urlOfView(new URL(window.location.href), next))
    setView(next)
  }
  return [view, open] as const
}

function Before({
  overview,
  token,
  onChange,
  refresh,
}: {
  overview: CodingOverview
  token: string
  onChange: (prep: Partial<CodingOverview['prep']>) => void
  refresh: () => Promise<void>
}) {
  const [view, open] = useView()
  const flush = useRef<(() => Promise<void>) | null>(null)
  const setup = useCandidateSetup(token)
  const brought = broughtItems(setup.setup)
  const closed = overview.prep.opensAt !== null
  const canBring = closed ? false : setup.setup ? setupShown(setup.setup) : !setup.failed
  const { prep } = overview
  const steps = prepSteps({
    sections: prep.sections.map((section) => section.title),
    read: prep.read,
    marks: prep.steps,
    canBring,
    brought,
    practice: prep.practice ? { used: overview.practice !== null } : null,
  })
  const percent = prepPercent(steps)
  const wanted = steps.find((step) => step.id === view.step)?.id
  const active = wanted ?? firstOpenStep(steps)
  const page = overview.attempt || closed ? 'interview' : view.page

  const leave = async (next: CodingView) => {
    try {
      await flush.current?.()
    } catch {
      return
    }
    open(next)
  }
  const goTo = (step: StepId, section?: number) => {
    const unread = prep.sections.findIndex((item) => !prep.read.includes(item.title))
    void leave({ page: 'prep', step, section: section ?? (step === 'read' && unread > 0 ? unread : 0) })
  }
  const interview = () => {
    window.scrollTo({ top: 0 })
    void leave({ page: 'interview', step: null, section: 0 })
  }
  const prepare = () => {
    window.scrollTo({ top: 0 })
    goTo(firstOpenStep(steps))
  }
  return (
    <CodingShell
      title={overview.openingTitle}
      nav={
        overview.attempt || closed
          ? undefined
          : { page, percent, onGo: (next) => (next === 'prep' ? prepare() : interview()) }
      }
    >
      {page === 'prep' ? (
        <Prep
          overview={overview}
          token={token}
          steps={steps}
          active={active}
          section={Math.min(view.section, Math.max(0, prep.sections.length - 1))}
          setup={setup}
          brought={brought}
          flush={flush}
          onRead={(read) => onChange({ read })}
          onMarks={(marks: PrepMark[]) => onChange({ steps: marks })}
          onGo={goTo}
          onInterview={interview}
          onPractice={async () => {
            await codingApi.practice(token)
            await refresh()
          }}
        />
      ) : (
        <Landing
          overview={overview}
          token={token}
          percent={percent}
          brought={canBring && setup.setup && !setup.setup.locked ? brought : null}
          onPrep={prepare}
          onSetup={() => goTo('setup')}
          onStart={async () => {
            await codingApi.start(token)
            await refresh()
          }}
        />
      )}
    </CodingShell>
  )
}

export function CodingPage({ token }: { token: string }) {
  const [load, setLoad] = useState<Load>(() => {
    setLocale(browserLocale(navigator.languages))
    return { state: 'loading' }
  })

  const refresh = useCallback(async () => {
    try {
      const overview = await codingApi.overview(token)
      setLocale(overview.locale)
      document.title = say('Entrevista de código', 'Coding interview')
      setLoad({ state: 'ready', overview })
    } catch (error) {
      const code = error instanceof TrialRequestError ? error.status : 0
      setLoad({ state: code === 404 ? 'gone' : code === 423 ? 'in_use' : 'error' })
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
  const blocked = load.state === 'in_use'
  const live = status === 'running' || practiceStatus === 'running'
  useEffect(() => {
    if (!waiting && !live && !blocked) return
    const timer = setInterval(() => void refresh(), waiting ? 3000 : 5000)
    return () => clearInterval(timer)
  }, [refresh, waiting, live, blocked])

  if (load.state === 'loading') {
    return (
      <CodingShell>
        <p className="c-muted" aria-busy="true">
          {say('Carregando…', 'Loading…')}
        </p>
      </CodingShell>
    )
  }
  if (load.state === 'in_use') {
    return (
      <CodingShell narrow>
        <Notice
          title={say('A prova está aberta em outro navegador', 'The interview is open in another browser')}
        >
          {say(
            'Ela funciona só no navegador em que começou. Volte para ele e continue. Se ele fechou ou você trocou de computador, responda à mensagem que trouxe o link. O time libera este navegador, e o seu trabalho está salvo.',
            'It only works in the browser where it started. Go back to that browser and continue. If it closed or you changed computers, reply to the message that brought the link. The team will allow this browser, and your work is safe.',
          )}
        </Notice>
      </CodingShell>
    )
  }
  if (load.state !== 'ready' || !overview) {
    return (
      <CodingShell narrow>
        <Notice
          title={
            load.state === 'gone'
              ? say('Este link não vale mais', 'This link is no longer valid')
              : say('A página não carregou', 'The page did not load')
          }
        >
          {load.state === 'gone'
            ? say(
                'O prazo acabou ou esta etapa já foi concluída. Se achar que é um engano, responda à mensagem que trouxe o link.',
                'The deadline passed or this step is already done. If you think this is a mistake, reply to the message that brought the link.',
              )
            : say('Confira a internet e recarregue a página.', 'Check your connection and reload the page.')}
        </Notice>
      </CodingShell>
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

  const shell = (content: ReactNode) => (
    <CodingShell title={overview.openingTitle} narrow>
      {content}
    </CodingShell>
  )
  if (overview.finished || status === 'done' || status === 'grading')
    return shell(<End overview={overview} />)
  if (restarting)
    return shell(
      <Notice busy title={say('O seu ambiente está reiniciando', 'Your environment is restarting')}>
        {say(
          'Os seus arquivos estão salvos. Isso leva até dois minutos, e o seu tempo fica parado até o ambiente abrir.',
          'Your files are safe. This takes up to two minutes, and your time stops until the environment opens.',
        )}
      </Notice>,
    )
  if (practiceStatus === 'starting' && !status)
    return shell(
      <Notice busy title={say('Preparando o treino', 'Getting the practice ready')}>
        {say(
          'Isso leva até dois minutos. O tempo do treino só começa a contar quando o ambiente abrir.',
          'This takes up to two minutes. The practice time only starts when the environment opens.',
        )}
      </Notice>,
    )
  if (status === 'starting')
    return shell(
      overview.set.position > 0 ? (
        <Notice
          busy
          title={`${say('Abrindo o', 'Opening')} ${setPlace(overview.set.position, overview.set.total).toLowerCase()}: ${overview.challenge.title}`}
        >
          {say(
            'Recebemos a entrega anterior. Isso leva até dois minutos, e o seu tempo fica parado até o ambiente abrir.',
            'We got your previous challenge. This takes up to two minutes, and your time stops until the environment opens.',
          )}
        </Notice>
      ) : (
        <Notice busy title={say('Preparando o seu ambiente', 'Getting your environment ready')}>
          {say(
            'Isso leva até dois minutos. O seu tempo só começa a contar de verdade quando o ambiente abrir.',
            'This takes up to two minutes. Your time only starts when the environment opens.',
          )}
        </Notice>
      ),
    )
  if (!overview.canStart && overview.available)
    return shell(
      <Notice title={say('Esta etapa não pode começar agora', 'This step cannot start right now')}>
        {say(
          'Responda à mensagem que trouxe o link e o time te ajuda.',
          'Reply to the message that brought the link and the team will help you.',
        )}
      </Notice>,
    )
  return (
    <Before
      overview={overview}
      token={token}
      refresh={refresh}
      onChange={(prep) =>
        setLoad((before) =>
          before.state === 'ready'
            ? { state: 'ready', overview: { ...before.overview, prep: { ...before.overview.prep, ...prep } } }
            : before,
        )
      }
    />
  )
}
