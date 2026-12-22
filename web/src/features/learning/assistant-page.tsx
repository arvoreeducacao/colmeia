import { CaretDown, Headset, SealCheck } from '@phosphor-icons/react'
import { useEffect, useRef, useState } from 'react'
import { useParams } from 'react-router'
import { ApiError } from '../../api/fetch-json.js'
import { interpolate } from '../../i18n/format.js'
import { displayName } from '../../session/session.js'
import { useSession } from '../../session/session-context.js'
import { pageTitle } from '../../shell/page-header.js'
import { Button } from '../../ui/button.js'
import { Composer } from '../../ui/composer.js'
import { useReloadable } from '../time/use-reloadable.js'
import { loadMine } from './api.js'
import { type AssistantAnswer, askAssistant } from './assistant-api.js'
import { assistantMessages as t } from './assistant-messages.js'
import { MyTracksBack, SecuritySide, SecurityTabs } from './my-tracks-page.js'
import './assistant.css'

export type AssistantTurn =
  { id: number; from: 'you'; text: string } | { id: number; from: 'agent'; answer: AssistantAnswer }

const maxLength = 8000

function Answer({ answer }: { answer: AssistantAnswer }) {
  return (
    <>
      {answer.verdict ? (
        <span className={`as-verdict as-${answer.verdict}`}>{t.verdicts[answer.verdict]}</span>
      ) : null}
      <p className="as-bubble">{answer.reply}</p>
      {answer.reported ? (
        <span className="as-reported">
          <SealCheck weight="fill" aria-hidden="true" />
          {t.reported}
        </span>
      ) : null}
      {answer.signals.length > 0 ? (
        <details className="as-signals">
          <summary>
            {t.signals}
            <CaretDown aria-hidden="true" />
          </summary>
          <ul>
            {answer.signals.map((signal) => (
              <li key={signal}>{signal}</li>
            ))}
          </ul>
        </details>
      ) : null}
    </>
  )
}

export function AssistantThread({
  name,
  turns,
  busy = false,
}: {
  name: string
  turns: readonly AssistantTurn[]
  busy?: boolean
}) {
  return (
    <ol className="as-thread" aria-label={t.thread} aria-live="polite">
      <li className="as-turn">
        <p className="as-bubble">{interpolate(t.hello, { name })}</p>
      </li>
      {turns.map((turn) => (
        <li key={turn.id} className={turn.from === 'you' ? 'as-turn as-you' : 'as-turn'}>
          <span className="e-visually-hidden">{turn.from === 'you' ? t.you : t.agent}: </span>
          {turn.from === 'you' ? <p className="as-bubble">{turn.text}</p> : <Answer answer={turn.answer} />}
        </li>
      ))}
      {busy ? (
        <li className="as-turn">
          <p className="as-bubble as-thinking">{t.thinking}</p>
        </li>
      ) : null}
    </ol>
  )
}

const failure = (error: unknown): AssistantAnswer => ({
  reply: error instanceof ApiError && error.status === 429 ? t.tooMany : t.failed,
  verdict: null,
  signals: [],
  reported: false,
})

export function AssistantPage() {
  const { trackId = '' } = useParams()
  const [turns, setTurns] = useState<AssistantTurn[]>([])
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const { resource: mine, reload } = useReloadable(() => loadMine)
  const end = useRef<HTMLDivElement>(null)
  const name = displayName(useSession()).trim().split(/\s+/)[0] ?? ''
  useEffect(() => {
    document.title = pageTitle(t.title)
  }, [])
  const length = turns.length
  useEffect(() => {
    if (length > 0) end.current?.scrollIntoView({ block: 'end' })
  }, [length])

  const ask = (raw: string) => {
    const question = raw.trim()
    if (!question || busy) return
    setBusy(true)
    setText('')
    setTurns((current) => [...current, { id: current.length, from: 'you', text: question }])
    askAssistant(question)
      .catch(failure)
      .then((answer) => {
        setTurns((current) => [...current, { id: current.length, from: 'agent', answer }])
        if (answer.reported) reload()
      })
      .finally(() => setBusy(false))
  }

  const ready = mine.status === 'ready' ? mine.data : null
  return (
    <div className="e-body lr-body">
      <div className="lr-mine">
        <section className="lr-path-area as-area" aria-labelledby="as-title">
          <MyTracksBack />
          <SecurityTabs trackId={trackId} on="assistant" />
          <header className="as-head">
            <span className="as-mark">
              <Headset aria-hidden="true" />
            </span>
            <div>
              <h1 id="as-title">{t.title}</h1>
              <p>{t.subtitle}</p>
            </div>
          </header>
          <AssistantThread name={name} turns={turns} busy={busy} />
          <div ref={end} className="as-end" />
          <div className="as-ask">
            <fieldset className="as-quick">
              <legend className="e-visually-hidden">{t.quickLabel}</legend>
              {t.quick.map((question) => (
                <Button key={question} size="sm" disabled={busy} onClick={() => ask(question)}>
                  {question}
                </Button>
              ))}
            </fieldset>
            <Composer
              value={text}
              onChange={setText}
              onSubmit={() => ask(text)}
              label={t.field}
              sendLabel={t.send}
              placeholder={t.placeholder}
              hint={t.hint}
              maxLength={maxLength}
              busy={busy}
            />
            <p className="as-privacy">{t.privacy}</p>
          </div>
        </section>
        <aside className="lr-side">
          <div className="lr-side-sticky">
            {ready?.security ? <SecuritySide days={ready.streakDays} numbers={ready.security} /> : null}
          </div>
        </aside>
      </div>
    </div>
  )
}
