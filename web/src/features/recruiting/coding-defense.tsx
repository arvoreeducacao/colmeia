import { WarningCircle } from '@phosphor-icons/react'
import { useId, useState } from 'react'
import { interpolate } from '../../i18n/format.js'
import { AiMark, AiWork } from '../../ui/ai.js'
import { Button } from '../../ui/button.js'
import type { RecruitingClient } from './api/client.js'
import type { CodingAttempt, CodingDefense } from './api/schemas.js'
import { formatRelativeTime } from './format.js'
import { InlineCode } from './inline-code.js'
import { messages } from './messages.js'

const text = messages.coding.defense

function Questions({ defense, now }: { defense: CodingDefense; now: Date }) {
  return (
    <>
      <p className="rc-defense-meta">
        <AiMark />
        <time dateTime={defense.generatedAt}>
          {interpolate(text.suggested, { when: formatRelativeTime(defense.generatedAt, now) })}
        </time>
      </p>
      <ol className="rc-defense" aria-label={text.list}>
        {defense.questions.map((item) => (
          <li key={item.question} className="rc-defense-item">
            <p className="rc-defense-question">
              <InlineCode text={item.question} />
            </p>
            <p className="rc-defense-why">
              <span className="rc-defense-label">{text.why}: </span>
              <InlineCode text={item.why} />
            </p>
            <details className="rc-defense-answer">
              <summary>{text.goodAnswer}</summary>
              <p>
                <InlineCode text={item.goodAnswer} />
              </p>
            </details>
          </li>
        ))}
      </ol>
    </>
  )
}

export function DefenseSection({
  attempt,
  client,
  now,
  onDefense,
}: {
  attempt: CodingAttempt
  client: Pick<RecruitingClient, 'generateCodingDefense'>
  now: Date
  onDefense: (defense: CodingDefense) => void
}) {
  const titleId = useId()
  const helpId = useId()
  const [startedAt, setStartedAt] = useState<number | null>(null)
  const [failed, setFailed] = useState(false)

  const generate = async () => {
    setStartedAt(Date.now())
    setFailed(false)
    try {
      onDefense(await client.generateCodingDefense(attempt.id))
    } catch {
      setFailed(true)
    } finally {
      setStartedAt(null)
    }
  }

  return (
    <section className="rc-coding-section rc-defense-section" aria-labelledby={titleId}>
      <h3 id={titleId} className="rc-brief-label">
        {text.title}
      </h3>
      {attempt.defense ? (
        <Questions defense={attempt.defense} now={now} />
      ) : (
        <>
          <p id={helpId} className="rc-defense-help">
            {text.help}
          </p>
          {startedAt !== null ? (
            <div role="status">
              <AiWork
                working
                label={text.working}
                doneLabel={text.done}
                startedAt={startedAt}
                seconds={null}
                steps={[]}
              />
            </div>
          ) : (
            <div className="rc-defense-start">
              <Button aria-describedby={helpId} onClick={() => void generate()}>
                <AiMark />
                {failed ? text.retry : text.generate}
              </Button>
            </div>
          )}
          {failed ? (
            <p className="rc-defense-failed" role="alert">
              <WarningCircle aria-hidden="true" />
              {text.failed}
            </p>
          ) : null}
        </>
      )}
    </section>
  )
}
