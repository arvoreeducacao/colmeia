import {
  ArrowRight,
  CaretRight,
  Check,
  FileText,
  ListChecks,
  TerminalWindow,
  Warning,
} from '@phosphor-icons/react'
import { useState } from 'react'
import { Checkbox } from '../../../web/src/ui/checkbox.js'
import { type CodingOverview, codingApi } from '../api.js'
import { deadline, dollars, failureOf } from '../copy.js'
import { Countdown } from '../countdown.js'
import { say } from '../i18n.js'

const howItWorks = () => [
  {
    icon: FileText,
    title: say('Leia o enunciado', 'Read the brief'),
    text: say(
      'Ele aparece quando o ambiente abre e fica ao lado do agente. Olhe os dados com atenção.',
      'It shows up when the environment opens and stays next to the agent. Look at the data closely.',
    ),
  },
  {
    icon: TerminalWindow,
    title: say('Conduza o Claude Code', 'Steer Claude Code'),
    text: say(
      'Ele já está aberto no seu ambiente. Planeje, delegue e questione.',
      'It is already open in your environment. Plan, delegate and question.',
    ),
  },
  {
    icon: ListChecks,
    title: say('Confira e entregue', 'Check and submit'),
    text: say(
      'Rode os testes, leia as mudanças e entregue. Outros testes rodam depois.',
      'Run the tests, read the changes and submit. Other tests run afterwards.',
    ),
  },
]

function Facts({ set }: { set: CodingOverview['set'] }) {
  const facts = [
    {
      value: String(set.total),
      label: set.total === 1 ? say('desafio', 'challenge') : say('desafios', 'challenges'),
    },
    { value: String(set.minutes), label: say('minutos', 'minutes') },
    { value: dollars(set.budgetUsd), label: say('limite de IA', 'AI limit') },
  ]
  return (
    <dl className="k-facts">
      {facts.map((fact) => (
        <div key={fact.label}>
          <dt>{fact.label}</dt>
          <dd>{fact.value}</dd>
        </div>
      ))}
    </dl>
  )
}

function StartCard({
  overview,
  token,
  brought,
  onSetup,
  onStart,
}: {
  overview: CodingOverview
  token: string
  brought: number | null
  onSetup: () => void
  onStart: () => Promise<void>
}) {
  const [agreed, setAgreed] = useState(overview.consented)
  const [sending, setSending] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const [wide] = useState(() => window.matchMedia('(min-width: 900px)').matches)
  const checks = [
    { ok: overview.available, label: say('Ambiente com o Claude Code', 'Environment with Claude Code') },
    { ok: true, label: say('Limite de IA reservado para você', 'AI limit reserved for you') },
    { ok: wide, label: say('Um computador, não um celular', 'A computer, not a phone') },
  ]
  const start = async () => {
    setSending(true)
    setFailure(null)
    try {
      if (!overview.consented) await codingApi.consent(token)
      await onStart()
    } catch (error) {
      setFailure(failureOf(error))
    }
    setSending(false)
  }
  return (
    <section className="k-start" aria-labelledby="k-start-title">
      <h2 id="k-start-title">{say('Antes de começar', 'Before you start')}</h2>
      <ul className="k-checks">
        {checks.map((check) => (
          <li key={check.label} className={check.ok ? '' : 'off'}>
            {check.ok ? <Check weight="bold" aria-hidden="true" /> : <Warning aria-hidden="true" />}
            {check.label}
            <span className="e-visually-hidden">
              {check.ok ? say(': tudo certo', ': all good') : say(': falta', ': missing')}
            </span>
          </li>
        ))}
      </ul>
      {brought === null ? null : (
        <button type="button" className="k-setup-link" onClick={onSetup}>
          <span>
            {brought
              ? say(
                  brought === 1 ? 'Você trouxe 1 item seu' : `Você trouxe ${brought} itens seus`,
                  brought === 1 ? 'You brought 1 item' : `You brought ${brought} items`,
                )
              : say(
                  'Traga as suas skills, o CLAUDE.md e os servidores MCP',
                  'Bring your skills, CLAUDE.md and MCP servers',
                )}
          </span>
          <CaretRight aria-hidden="true" />
        </button>
      )}
      {overview.attempt?.failed ? (
        <p className="c-alert" role="alert">
          {say(
            'O ambiente teve um problema do nosso lado e a tentativa anterior não valeu. Você pode começar de novo.',
            'The environment had a problem on our side and the previous attempt did not count. You can start again.',
          )}
        </p>
      ) : null}
      {overview.consented ? null : (
        <Checkbox checked={agreed} onChange={setAgreed} required className="k-consent">
          <span>
            {say(
              'Li as regras e aceito que a entrevista seja gravada.',
              'I read the rules and agree that the interview is recorded.',
            )}
          </span>
        </Checkbox>
      )}
      {failure ? (
        <p className="c-alert" role="alert">
          {failure}
        </p>
      ) : null}
      <button
        type="button"
        className="e-btn e-btn-primary e-btn-lg k-wide"
        disabled={sending || !agreed || !overview.canStart}
        onClick={() => void start()}
      >
        {sending
          ? say('Preparando…', 'Getting ready…')
          : say('Começar e ligar o relógio', 'Start and run the clock')}
        {sending ? null : <ArrowRight aria-hidden="true" />}
      </button>
      <p className="k-small">
        {say(`Comece até ${deadline(overview.expiresAt)}.`, `Start by ${deadline(overview.expiresAt)}.`)}
      </p>
    </section>
  )
}

function prepSummary(overview: CodingOverview, bring: boolean): string {
  const { sections, practice } = overview.prep
  const parts = [
    say('Como trabalhamos', 'How we work'),
    sections.length === 0
      ? ''
      : sections.length === 1
        ? say('1 leitura curta', '1 short reading')
        : say(`${sections.length} leituras curtas`, `${sections.length} short readings`),
    practice ? say('um treino com a IA', 'practice with the AI') : '',
    bring ? say('a sua configuração', 'your setup') : '',
  ]
  return parts.filter(Boolean).join(' · ')
}

export function Landing({
  overview,
  token,
  percent,
  brought,
  onPrep,
  onSetup,
  onStart,
}: {
  overview: CodingOverview
  token: string
  percent: number
  brought: number | null
  onPrep: () => void
  onSetup: () => void
  onStart: () => Promise<void>
}) {
  const { set } = overview
  const rules = [
    {
      title: say('Pode usar.', 'Allowed.'),
      text: say(
        'Claude Code, documentação e busca na internet. Use o agente o quanto quiser. O ambiente acessa sites e pacotes pelas portas 80 e 443. Outras conexões, como SSH, não funcionam.',
        'Claude Code, documentation and web search. Use the agent as much as you want. The environment reaches sites and packages through ports 80 and 443. Other connections, such as SSH, do not work.',
      ),
    },
    {
      title: say('Fica gravado.', 'Recorded.'),
      text: say(
        'O terminal, os seus arquivos e as mensagens que você manda para a IA. Só o time que avalia esta vaga vê.',
        'The terminal, your files and the messages you send to the AI. Only the team that reviews this opening sees them.',
      ),
    },
    {
      title: say('A IA tem prazo.', 'The AI has a time limit.'),
      text: say(
        `O acesso liga quando o ambiente abre. Ele desliga depois de ${set.minutes} minutos ou quando você entrega o último desafio.`,
        `Access starts when the environment opens. It ends after ${set.minutes} minutes or when you submit the last challenge.`,
      ),
    },
    {
      title: say('O tempo acabou?', 'Out of time?'),
      text: say('Entregamos o que estiver pronto.', 'We submit what is ready.'),
    },
  ]
  return (
    <>
      <div className="k-hero">
        <div className="k-hero-copy">
          <h1>
            {say(`Oi, ${overview.firstName}.`, `Hi, ${overview.firstName}.`)}
            <br />
            {say('Construa junto com o agente.', 'Build together with the agent.')}
          </h1>
          <p className="k-lead">
            {say(
              'O Claude Code é o centro desta entrevista, como no trabalho de verdade. Digitar rápido conta pouco. O que conta é como você entende o problema, conduz o agente e confere o que ele fez.',
              'Claude Code is at the center of this interview, as in real work. Typing fast matters little. What matters is how you understand the problem, steer the agent and check what it did.',
            )}
          </p>
          <Facts set={set} />
          {overview.scheduledAt && !overview.attempt ? (
            <Countdown
              at={overview.scheduledAt}
              title={say('A sua entrevista', 'Your interview')}
              past={say('É agora. Comece quando quiser.', 'It is time. Start when you are ready.')}
            />
          ) : null}
        </div>
        <StartCard overview={overview} token={token} brought={brought} onSetup={onSetup} onStart={onStart} />
      </div>

      {overview.attempt ? null : overview.prep.opensAt ? (
        <p className="k-callout is-closed">
          <span className="k-callout-text">
            <strong>
              {say(
                `A sua preparação abre em ${deadline(overview.prep.opensAt)}`,
                `Your preparation opens on ${deadline(overview.prep.opensAt)}`,
              )}
            </strong>
            <span>
              {say(
                'Volte a este mesmo link para ler o que preparar.',
                'Come back to this same link to read what to prepare.',
              )}
            </span>
          </span>
        </p>
      ) : (
        <button type="button" className="k-callout" onClick={onPrep}>
          <span className="k-callout-text">
            <strong>
              {percent === 0
                ? say('Prepare-se antes de começar', 'Get ready before you start')
                : percent === 100
                  ? say('A sua preparação está completa', 'Your preparation is complete')
                  : say(`A sua preparação está em ${percent}%`, `Your preparation is at ${percent}%`)}
            </strong>
            <span>{prepSummary(overview, brought !== null)}</span>
          </span>
          <span className="k-callout-go">
            {say('Abrir a preparação', 'Open the preparation')}
            <ArrowRight aria-hidden="true" />
          </span>
        </button>
      )}

      <section className="k-how" aria-label={say('Como funciona', 'How it works')}>
        {howItWorks().map(({ icon: Icon, title, text }) => (
          <div key={title}>
            <Icon aria-hidden="true" />
            <h2>{title}</h2>
            <p>{text}</p>
          </div>
        ))}
      </section>

      <div className="k-lower">
        <section aria-labelledby="k-session">
          <h2 id="k-session">{say('A sua entrevista', 'Your interview')}</h2>
          <ol className="k-challenges">
            {set.challenges.map((challenge) => (
              <li key={challenge.position}>
                <span className={challenge.title ? '' : 'locked'}>
                  {challenge.title ??
                    say('Abre quando você entregar o anterior', 'Opens when you submit the previous one')}
                </span>
                <span className="k-minutes">{`${set.total > 1 ? challenge.minutes : set.minutes} min`}</span>
              </li>
            ))}
          </ol>
          {set.total > 1 ? (
            <p className="k-small">
              {say(
                `São ${set.minutes} minutos no total. O tempo que sobra passa para o próximo desafio.`,
                `There are ${set.minutes} minutes in total. Time you save goes to the next challenge.`,
              )}
            </p>
          ) : null}
        </section>
        <section aria-labelledby="k-rules">
          <h2 id="k-rules">{say('As regras', 'The rules')}</h2>
          <ul className="k-rules">
            {rules.map((rule) => (
              <li key={rule.title}>
                <strong>{rule.title}</strong> {rule.text}
              </li>
            ))}
          </ul>
        </section>
      </div>
    </>
  )
}
