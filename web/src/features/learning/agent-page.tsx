import { ArrowUp, ShieldCheck, ShieldWarning, WarningOctagon } from '@phosphor-icons/react'
import { type FormEvent, useEffect, useRef, useState } from 'react'
import { ApiError } from '../../api/fetch-json.js'
import { interpolate, plural } from '../../i18n/format.js'
import { displayName } from '../../session/session.js'
import { useSession } from '../../session/session-context.js'
import { PageHeader } from '../../shell/page-header.js'
import { type AgentAnswer, type AgentVerdict, askAgent } from './agent-api.js'
import { agentMessages as t } from './agent-messages.js'
import { replyText } from './agent-reply.js'
import './agent.css'

export const securityAgentRoute = '/me/security-agent'

export type Bubble =
  | { id: number; from: 'you'; text: string }
  | {
      id: number
      from: 'agent'
      text: string
      verdict?: AgentVerdict
      technical?: NonNullable<AgentAnswer['technical']>
    }

const verdictIcons = { likely_scam: WarningOctagon, suspicious: ShieldWarning, safe: ShieldCheck } as const

function Technical({ technical }: { technical: NonNullable<AgentAnswer['technical']> }) {
  return (
    <details className="ag-tech">
      <summary>{t.technical.title}</summary>
      <p>
        {technical.domains.length
          ? interpolate(t.technical.domains, { list: technical.domains.join(', ') })
          : t.technical.noDomains}
      </p>
      <p>{plural(technical.urls, t.technical.links)}</p>
      <p className="e-muted">{t.technical.note}</p>
    </details>
  )
}

export function ChatThread({ bubbles, pending }: { bubbles: readonly Bubble[]; pending: boolean }) {
  return (
    <div className="ag-thread" role="log" aria-live="polite" aria-label={t.threadLabel}>
      {bubbles.map((bubble) => {
        if (bubble.from === 'you') {
          return (
            <div key={bubble.id} className="ag-msg ag-you">
              <span className="e-visually-hidden">{t.you}: </span>
              {bubble.text}
            </div>
          )
        }
        const Icon = bubble.verdict ? verdictIcons[bubble.verdict] : null
        return (
          <div key={bubble.id} className="ag-agent">
            {bubble.verdict && Icon ? (
              <span className={`ag-verdict ag-${bubble.verdict}`}>
                <Icon aria-hidden="true" weight="fill" />
                {t.verdicts[bubble.verdict]}
              </span>
            ) : null}
            <div className="ag-msg ag-them">
              <span className="e-visually-hidden">{t.agent}: </span>
              {bubble.text}
            </div>
            {bubble.technical ? <Technical technical={bubble.technical} /> : null}
          </div>
        )
      })}
      {pending ? (
        <p className="ag-msg ag-them ag-pending" role="status">
          {t.thinking}
        </p>
      ) : null}
    </div>
  )
}

export function answerBubble(id: number, answer: AgentAnswer): Bubble {
  return {
    id,
    from: 'agent',
    text: replyText(answer),
    verdict: answer.verdict,
    technical: answer.technical ?? undefined,
  }
}

export function quickDraft(question: string, current: string): string {
  const rest = current.trim()
  return rest ? `${question}\n\n${rest}` : `${question}\n\n`
}

export function errorText(error: unknown): string {
  return error instanceof ApiError && error.status === 429 ? t.errors.rateLimited : t.errors.failed
}

export function SecurityAgentPage() {
  const session = useSession()
  const nextId = useRef(1)
  const [bubbles, setBubbles] = useState<Bubble[]>(() => [
    { id: 0, from: 'agent', text: interpolate(t.greeting, { name: displayName(session) }) },
  ])
  const [input, setInput] = useState('')
  const [pending, setPending] = useState(false)
  const endRef = useRef<HTMLDivElement>(null)
  const fieldRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    if (bubbles.length > 1) endRef.current?.scrollIntoView?.({ block: 'end', behavior: 'smooth' })
  }, [bubbles])

  const send = async (raw: string) => {
    const text = raw.trim()
    if (!text || pending) return
    const asked = nextId.current++
    setInput('')
    setBubbles((current) => [...current, { id: asked, from: 'you', text }])
    setPending(true)
    try {
      const answer = await askAgent(text)
      setBubbles((current) => [...current, answerBubble(nextId.current++, answer)])
    } catch (error) {
      setBubbles((current) => [...current, { id: nextId.current++, from: 'agent', text: errorText(error) }])
    } finally {
      setPending(false)
    }
  }

  const startWith = (question: string) => {
    setInput(quickDraft(question, input))
    const field = fieldRef.current
    if (field) {
      field.focus()
      requestAnimationFrame(() => field.setSelectionRange(field.value.length, field.value.length))
    }
  }

  const submit = (event: FormEvent) => {
    event.preventDefault()
    void send(input)
  }

  return (
    <>
      <PageHeader title={t.title} meta={t.subtitle} />
      <div className="e-body ag-body">
        <section className="ag-chat" aria-label={t.title}>
          <ChatThread bubbles={bubbles} pending={pending} />
          <div ref={endRef} />
          <div className="ag-compose">
            <fieldset className="ag-quick">
              <legend className="e-visually-hidden">{t.quickLabel}</legend>
              {t.quick.map((question) => (
                <button
                  key={question.text}
                  type="button"
                  disabled={pending}
                  onClick={() => (question.send ? void send(question.text) : startWith(question.text))}
                >
                  {question.text}
                </button>
              ))}
            </fieldset>
            <form className="ag-form" onSubmit={submit}>
              <label htmlFor="ag-field" className="e-visually-hidden">
                {t.field}
              </label>
              <textarea
                ref={fieldRef}
                id="ag-field"
                className="ag-field"
                rows={3}
                maxLength={4000}
                value={input}
                placeholder={t.field}
                onChange={(event) => setInput(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return
                  event.preventDefault()
                  void send(input)
                }}
              />
              <button type="submit" className="ag-send" disabled={pending || !input.trim()}>
                <ArrowUp aria-hidden="true" weight="bold" />
                <span className="e-visually-hidden">{t.send}</span>
              </button>
            </form>
            <p className="ag-privacy e-muted">{t.privacy}</p>
          </div>
        </section>
      </div>
    </>
  )
}
