import { useEffect, useState } from 'react'
import { deadline, timeLeft } from './copy.js'
import { say } from './i18n.js'

export function Countdown({ at, title, past }: { at: string; title: string; past: string }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1_000)
    return () => window.clearInterval(timer)
  }, [])
  const units = timeLeft(at, now)
  return (
    <section className="k-date">
      <h2>{title}</h2>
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
        <p>{past}</p>
      )}
    </section>
  )
}
