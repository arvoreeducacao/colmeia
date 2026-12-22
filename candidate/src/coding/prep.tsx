import { ArrowLeft, ArrowRight, Check, Minus, Play } from '@phosphor-icons/react'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { type CodingOverview, codingApi, type PrepMark } from '../api.js'
import { BriefText } from '../brief.js'
import { dollars, failureOf } from '../copy.js'
import { Countdown } from '../countdown.js'
import { say } from '../i18n.js'
import { BringSetup, type FlushRef, type SetupState } from '../setup/bring-setup.js'
import {
  neighbor,
  nextUnread,
  type PrepStep,
  prepPercent,
  type StepId,
  type StepStatus,
  settled,
} from './steps.js'

const names = (): Record<StepId, string> => ({
  welcome: say('Boas-vindas', 'Welcome'),
  read: say('Leitura', 'Reading'),
  setup: say('A sua configuração', 'Your setup'),
  practice: say('Teste a IA', 'Try the AI'),
  ready: say('Tudo pronto', 'All set'),
})

const statusText = (step: PrepStep): string => {
  if (step.id === 'read') return say(`${step.done} de ${step.total}`, `${step.done} of ${step.total}`)
  if (step.id === 'ready') return say('A sua entrevista', 'Your interview')
  if (step.status === 'done') return say('Feito', 'Done')
  if (step.status === 'skipped') return say('Pulado', 'Skipped')
  return step.optional ? say('Opcional', 'Optional') : say('Como trabalhamos', 'How we work')
}

function StatusMark({ status, children }: { status: StepStatus; children?: ReactNode }) {
  if (status === 'done') return <Check weight="bold" />
  if (status === 'skipped') return <Minus weight="bold" />
  return children
}

function Rail({
  steps,
  active,
  sections,
  read,
  section,
  onGo,
}: {
  steps: PrepStep[]
  active: StepId
  sections: string[]
  read: string[]
  section: number
  onGo: (id: StepId, section?: number) => void
}) {
  return (
    <ol className="k-rail" aria-label={say('Etapas da preparação', 'Preparation steps')}>
      {steps.map((step, index) => (
        <li key={step.id} className={step.id === active ? 'on' : ''}>
          <button
            type="button"
            aria-current={step.id === active ? 'step' : undefined}
            onClick={() => onGo(step.id)}
          >
            <span className={settled(step.status) ? 'k-mark done' : 'k-mark'} aria-hidden="true">
              <StatusMark status={step.status}>{index + 1}</StatusMark>
            </span>
            <span className="k-rail-name">
              {names()[step.id]}
              <small>{statusText(step)}</small>
            </span>
          </button>
          {step.id === 'read' && active === 'read' && sections.length > 1 ? (
            <ol>
              {sections.map((title, at) => (
                <li key={title}>
                  <button
                    type="button"
                    aria-current={at === section ? 'true' : undefined}
                    onClick={() => onGo('read', at)}
                  >
                    {read.includes(title) ? <Check weight="bold" aria-hidden="true" /> : <i />}
                    {title}
                    {read.includes(title) ? (
                      <span className="e-visually-hidden">{say(', lida', ', read')}</span>
                    ) : null}
                  </button>
                </li>
              ))}
            </ol>
          ) : null}
        </li>
      ))}
    </ol>
  )
}

function Actions({ onBack, children }: { onBack?: (() => void) | undefined; children: ReactNode }) {
  return (
    <div className="k-actions">
      {onBack ? (
        <button type="button" className="e-btn e-btn-quiet" onClick={onBack}>
          <ArrowLeft aria-hidden="true" />
          {say('Voltar', 'Back')}
        </button>
      ) : null}
      <span>{children}</span>
    </div>
  )
}

function Primary({
  children,
  disabled,
  onClick,
}: {
  children: ReactNode
  disabled?: boolean
  onClick: () => void
}) {
  return (
    <button type="button" className="e-btn e-btn-primary e-btn-lg" disabled={disabled} onClick={onClick}>
      {children}
      <ArrowRight aria-hidden="true" />
    </button>
  )
}

function Welcome({ overview, steps }: { overview: CodingOverview; steps: PrepStep[] }) {
  const { sections, practice, howWeWork } = overview.prep
  const ahead: Partial<Record<StepId, string>> = {
    read:
      sections.length === 1
        ? say('Uma leitura curta.', 'One short reading.')
        : say(
            `${sections.length} leituras curtas, uma por vez.`,
            `${sections.length} short readings, one at a time.`,
          ),
    setup: say(
      'Opcional. As skills, o CLAUDE.md e os servidores MCP que você já usa.',
      'Optional. The skills, the CLAUDE.md and the MCP servers you already use.',
    ),
    practice: say(
      `Opcional. Um treino de ${practice?.minutes ?? 0} minutos com o Claude Code, sem avaliação.`,
      `Optional. A ${practice?.minutes ?? 0} minute practice with Claude Code, not graded.`,
    ),
    ready: say('A data e o caminho para a entrevista.', 'The date and the way into the interview.'),
  }
  return (
    <>
      <p className="k-lead">
        {say(
          'Siga no seu ritmo e volte quando quiser: o seu progresso fica salvo. Nada aqui vale nota. O relógio só liga quando você começa a entrevista.',
          'Go at your own pace and come back when you want: your progress is saved. Nothing here is graded. The clock only runs when you start the interview.',
        )}
      </p>
      {howWeWork ? (
        <section className="k-block">
          <h2>{say('Como trabalhamos', 'How we work')}</h2>
          <BriefText text={howWeWork} />
        </section>
      ) : null}
      <section className="k-block">
        <h2>{say('O que vem agora', 'What comes next')}</h2>
        <dl className="k-ahead">
          {steps.slice(1).map((step) => (
            <div key={step.id}>
              <dt>{names()[step.id]}</dt>
              <dd>{ahead[step.id]}</dd>
            </div>
          ))}
        </dl>
      </section>
    </>
  )
}

const hostOf = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return ''
  }
}

function Reading({ section }: { section: CodingOverview['prep']['sections'][number] }) {
  return (
    <div className="k-reading">
      {section.body ? <BriefText text={section.body} /> : null}
      {section.links.length ? (
        <ul className="k-links">
          {section.links.map((link) => (
            <li key={link.url}>
              <a href={link.url} target="_blank" rel="noreferrer noopener">
                {link.title}
              </a>
              <small>{hostOf(link.url)}</small>
              {link.why ? <p>{link.why}</p> : null}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}

function Practice({
  overview,
  token,
  brought,
  onPractice,
}: {
  overview: CodingOverview
  token: string
  brought: number
  onPractice: () => Promise<void>
}) {
  const [sending, setSending] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const offer = overview.prep.practice
  if (!offer) return null
  const used = overview.practice !== null
  const facts = [
    {
      label: say('Dentro', 'Inside'),
      value: offer.free ? say('Um projeto de exemplo', 'A sample project') : offer.title,
    },
    {
      label: say('A sua configuração', 'Your setup'),
      value: brought ? say('Já instalada', 'Installed') : say('Nenhuma', 'None'),
    },
    { label: say('Tempo', 'Time'), value: `${offer.minutes} min` },
    {
      label: say('Limite de IA', 'AI limit'),
      value: say(`${dollars(offer.budgetUsd)}, só do treino`, `${dollars(offer.budgetUsd)}, practice only`),
    },
  ]
  return (
    <>
      <p className="k-lead">
        {say(
          'Passe alguns minutos no mesmo ambiente da entrevista: o Claude Code aberto, os arquivos, os testes e um navegador. O time só vê se você treinou, por quanto tempo e quantas mensagens mandou.',
          'Spend a few minutes in the same environment as the interview: Claude Code open, the files, the tests and a browser. The team only sees whether you practiced, for how long and how many messages you sent.',
        )}
      </p>
      <section className="k-practice">
        <dl>
          {facts.map((fact) => (
            <div key={fact.label}>
              <dt>{fact.label}</dt>
              <dd>{fact.value}</dd>
            </div>
          ))}
        </dl>
        {failure ? (
          <p className="c-alert" role="alert">
            {failure}
          </p>
        ) : null}
        <div className="k-practice-foot">
          {used ? (
            <p>
              <Check weight="bold" aria-hidden="true" />
              {offer.usedMinutes === null
                ? say('Você já treinou.', 'You already practiced.')
                : say(
                    offer.usedMinutes === 1
                      ? 'Você treinou por 1 minuto.'
                      : `Você treinou por ${offer.usedMinutes} minutos.`,
                    offer.usedMinutes === 1
                      ? 'You practiced for 1 minute.'
                      : `You practiced for ${offer.usedMinutes} minutes.`,
                  )}
            </p>
          ) : (
            <>
              <button
                type="button"
                className="e-btn"
                disabled={sending || !overview.available}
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
                <Play aria-hidden="true" />
                {sending
                  ? say('Abrindo…', 'Opening…')
                  : overview.consented
                    ? say('Abrir o treino', 'Open the practice')
                    : say('Concordo e quero treinar', 'I agree, open the practice')}
              </button>
              <p>
                {say(
                  'É um treino só, gravado como a entrevista e sem avaliação. O tempo dele começa quando o ambiente abrir.',
                  'You can practice once. It is recorded like the interview and not graded. Its time starts when the environment opens.',
                )}
              </p>
            </>
          )}
        </div>
      </section>
    </>
  )
}

function Ready({
  overview,
  steps,
  brought,
  onGo,
  onInterview,
}: {
  overview: CodingOverview
  steps: PrepStep[]
  brought: number
  onGo: (id: StepId) => void
  onInterview: () => void
}) {
  const before = steps.filter((step) => step.id !== 'ready')
  const open = before.filter((step) => !settled(step.status)).length
  const value = (step: PrepStep) => {
    if (step.id === 'read') return say(`${step.done} de ${step.total}`, `${step.done} of ${step.total}`)
    if (step.id === 'setup' && brought)
      return brought === 1
        ? say('1 item pronto', '1 item ready')
        : say(`${brought} itens prontos`, `${brought} items ready`)
    if (step.status === 'done') return say('Feito', 'Done')
    if (step.status === 'skipped') return say('Pulado', 'Skipped')
    return say('Ainda não', 'Not yet')
  }
  return (
    <>
      <p className="k-lead">
        {open === 0
          ? say(
              'Agora é só abrir a página da entrevista e começar quando quiser.',
              'Now just open the interview page and start when you want.',
            )
          : open === 1
            ? say(
                'Falta uma etapa. Nada é obrigatório, mas ajuda.',
                'One step left. Nothing is required, but it helps.',
              )
            : say(
                `Faltam ${open} etapas. Nada é obrigatório, mas ajuda.`,
                `${open} steps left. Nothing is required, but it helps.`,
              )}
      </p>
      <ul className="k-review">
        {before.map((step) => (
          <li key={step.id}>
            <button type="button" onClick={() => onGo(step.id)}>
              <span className={settled(step.status) ? 'k-mark done' : 'k-mark'} aria-hidden="true">
                <StatusMark status={step.status} />
              </span>
              <span>{step.id === 'welcome' ? say('Como trabalhamos', 'How we work') : names()[step.id]}</span>
              <span className="k-minutes">{value(step)}</span>
            </button>
          </li>
        ))}
      </ul>
      <Actions onBack={() => onGo(before.at(-1)?.id ?? 'welcome')}>
        <Primary onClick={onInterview}>
          {say('Ir para a página da entrevista', 'Go to the interview page')}
        </Primary>
      </Actions>
      <p className="k-small">
        {overview.canStart
          ? say(
              'O relógio só liga quando você apertar Começar lá.',
              'The clock only runs when you press Start there.',
            )
          : null}
      </p>
    </>
  )
}

export function Prep({
  overview,
  token,
  steps,
  active,
  section,
  setup,
  brought,
  flush,
  onRead,
  onMarks,
  onGo,
  onInterview,
  onPractice,
}: {
  overview: CodingOverview
  token: string
  steps: PrepStep[]
  active: StepId
  section: number
  setup: SetupState
  brought: number
  flush: FlushRef
  onRead: (read: string[]) => void
  onMarks: (marks: PrepMark[]) => void
  onGo: (id: StepId, section?: number) => void
  onInterview: () => void
  onPractice: () => Promise<void>
}) {
  const [failure, setFailure] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)
  const place = `${active}-${section}`
  const shown = useRef(place)
  useEffect(() => {
    if (shown.current === place) return
    shown.current = place
    setFailure(null)
    heading.current?.focus({ preventScroll: true })
    window.scrollTo({ top: 0 })
  }, [place])

  const { sections, read } = overview.prep
  const titles = sections.map((item) => item.title)
  const current = sections[section] ?? sections[0]
  const index = steps.findIndex((step) => step.id === active)
  const next = () => onGo(neighbor(steps, active, 1) ?? 'ready')
  const previous = neighbor(steps, active, -1)
  const back = previous ? () => onGo(previous) : undefined
  const percent = prepPercent(steps)

  const run = async (work: () => Promise<void>) => {
    setSaving(true)
    setFailure(null)
    try {
      await work()
    } catch (error) {
      setFailure(failureOf(error))
    }
    setSaving(false)
  }
  const markAndGo = (mark: PrepMark) =>
    void run(async () => {
      onMarks((await codingApi.markStep(token, mark)).steps)
      next()
    })
  const readAndGo = () =>
    void run(async () => {
      if (!current) return next()
      const done = read.includes(current.title)
        ? read
        : (await codingApi.readSection(token, current.title, true)).read
      onRead(done)
      const following =
        section + 1 < titles.length ? titles[section + 1] : nextUnread(titles, done, current.title)
      if (following) onGo('read', titles.indexOf(following))
      else next()
    })
  const unread = () =>
    void run(async () => {
      if (current) onRead((await codingApi.readSection(token, current.title, false)).read)
    })

  const ready = steps.at(-1)?.status === 'done'
  const title: Record<StepId, string> = {
    welcome: say(
      `Prepare-se, ${overview.firstName}. Mostre como você trabalha.`,
      `Get ready, ${overview.firstName}. Show how you work.`,
    ),
    read: current?.title ?? names().read,
    setup: say('Traga a sua configuração', 'Bring your setup'),
    practice: names().practice,
    ready: ready
      ? say(`Tudo pronto, ${overview.firstName}.`, `All set, ${overview.firstName}.`)
      : say(`Quase lá, ${overview.firstName}.`, `Almost there, ${overview.firstName}.`),
  }

  return (
    <div className="k-prep">
      <aside className="k-side">
        <div className="k-progress">
          <span id="k-progress-label">{say('A sua preparação', 'Your preparation')}</span>
          <span>{percent}%</span>
          <progress max={100} value={percent} aria-labelledby="k-progress-label" />
        </div>
        <Rail steps={steps} active={active} sections={titles} read={read} section={section} onGo={onGo} />
        <Countdown
          at={overview.scheduledAt ?? overview.expiresAt}
          title={
            overview.scheduledAt
              ? say('A sua entrevista', 'Your interview')
              : say('Tempo para começar', 'Time left to start')
          }
          past={say('É agora.', 'It is time.')}
        />
      </aside>
      <article className="k-step" aria-labelledby="k-step-title">
        <p className="k-kicker">
          {say(`Etapa ${index + 1} de ${steps.length}`, `Step ${index + 1} of ${steps.length}`)}
          {active === 'read' && titles.length > 1
            ? say(
                `, leitura ${section + 1} de ${titles.length}`,
                `, reading ${section + 1} of ${titles.length}`,
              )
            : ''}
          {steps[index]?.optional ? say(', opcional', ', optional') : ''}
        </p>
        <h1 id="k-step-title" ref={heading} tabIndex={-1}>
          {title[active]}
        </h1>
        {failure ? (
          <p className="c-alert" role="alert">
            {failure}
          </p>
        ) : null}
        {active === 'welcome' ? (
          <>
            <Welcome overview={overview} steps={steps} />
            <Actions>
              <Primary disabled={saving} onClick={() => markAndGo('welcome')}>
                {say('Vamos lá', 'Let’s go')}
              </Primary>
            </Actions>
          </>
        ) : null}
        {active === 'read' && current ? (
          <>
            <Reading section={current} />
            <Actions onBack={section > 0 ? () => onGo('read', section - 1) : back}>
              {read.includes(current.title) ? (
                <button type="button" className="e-btn e-btn-quiet" disabled={saving} onClick={unread}>
                  {say('Marcar como não lida', 'Mark as unread')}
                </button>
              ) : null}
              <Primary disabled={saving} onClick={readAndGo}>
                {read.includes(current.title) ? say('Próxima', 'Next') : say('Li, próxima', 'Read, next')}
              </Primary>
            </Actions>
          </>
        ) : null}
        {active === 'setup' ? (
          <>
            <p className="k-lead">
              {overview.prep.practice
                ? say(
                    'Se você já trabalha com skills, com um CLAUDE.md ou com servidores MCP, adicione aqui. Eles já vêm instalados no treino e na entrevista, e o time vê o que você trouxe. Não trazer nada também está ótimo.',
                    'If you already work with skills, a CLAUDE.md or MCP servers, add them here. They come installed in the practice and in the interview, and the team sees what you brought. Bringing nothing is fine too.',
                  )
                : say(
                    'Se você já trabalha com skills, com um CLAUDE.md ou com servidores MCP, adicione aqui. Eles já vêm instalados na entrevista, e o time vê o que você trouxe. Não trazer nada também está ótimo.',
                    'If you already work with skills, a CLAUDE.md or MCP servers, add them here. They come installed in the interview, and the team sees what you brought. Bringing nothing is fine too.',
                  )}
            </p>
            <BringSetup token={token} state={setup} flush={flush} />
            <Actions onBack={back}>
              {brought ? (
                <Primary disabled={saving} onClick={() => markAndGo('setup')}>
                  {say('Próxima', 'Next')}
                </Primary>
              ) : (
                <button
                  type="button"
                  className="e-btn e-btn-lg"
                  disabled={saving}
                  onClick={() => markAndGo('setup_skipped')}
                >
                  {say('Pular', 'Skip')}
                </button>
              )}
            </Actions>
          </>
        ) : null}
        {active === 'practice' ? (
          <>
            <Practice overview={overview} token={token} brought={brought} onPractice={onPractice} />
            <Actions onBack={back}>
              {overview.practice ? (
                <Primary disabled={saving} onClick={() => markAndGo('practice')}>
                  {say('Próxima', 'Next')}
                </Primary>
              ) : (
                <button
                  type="button"
                  className="e-btn e-btn-lg"
                  disabled={saving}
                  onClick={() => markAndGo('practice_skipped')}
                >
                  {say('Pular', 'Skip')}
                </button>
              )}
            </Actions>
          </>
        ) : null}
        {active === 'ready' ? (
          <Ready overview={overview} steps={steps} brought={brought} onGo={onGo} onInterview={onInterview} />
        ) : null}
      </article>
    </div>
  )
}
