import { useEffect, useState } from 'react'
import { deadline, timeLeft } from './copy.js'
import { say } from './i18n.js'

export function InterviewDate({ at }: { at: string }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1_000)
    return () => window.clearInterval(timer)
  }, [])
  const units = timeLeft(at, now)
  return (
    <section className="c-card c-date">
      <h2>{say('A sua entrevista', 'Your interview')}</h2>
      <p>
        {deadline(at)}
        {say(', no horário de Brasília', ' (Brasília time)')}
      </p>
      {units ? (
        <div className="c-units" role="timer" aria-live="off">
          {units.map((unit) => (
            <div key={unit.label}>
              <strong>{unit.value}</strong>
              <span>{unit.label}</span>
            </div>
          ))}
        </div>
      ) : (
        <p className="c-date-now">
          {say('É agora. Quando quiser, comece abaixo.', 'It is time. Start below when you are ready.')}
        </p>
      )}
    </section>
  )
}
