import { Link } from 'react-router'
import { formatCalendarDate, interpolate, plural } from '../../i18n/format.js'
import { HelpTip } from '../../ui/help-tip.js'
import { historyPath } from '../hiring-history/parts.js'
import type { HiringPace } from './api.js'
import { Bar } from './bar.js'
import { indicatorsMessages } from './messages.js'

const t = indicatorsMessages.pace

const days = (value: number) => plural(Math.round(value), t.days)

type Cut = HiringPace['cuts'][number]

function groupName(key: Cut['key'], name: string): string {
  if (key !== 'workplace') return name
  return Object.hasOwn(t.workplaces, name) ? t.workplaces[name as keyof typeof t.workplaces] : name
}

function PaceCut({ cut }: { cut: Cut }) {
  const shown = cut.groups.flatMap(({ name, openings, medianDays }) =>
    medianDays === null ? [] : [{ name: groupName(cut.key, name), openings, medianDays }],
  )
  const few = cut.groups
    .filter((group) => group.medianDays === null)
    .map((group) => `${groupName(cut.key, group.name)} (${group.openings})`)
  const max = Math.max(0, ...shown.map((group) => group.medianDays))
  const title = `in-pace-${cut.key}`
  return (
    <section aria-labelledby={title}>
      <h3 className="in-h3" id={title}>
        {t.cuts[cut.key]}
      </h3>
      {shown.length > 0 ? (
        <table className="e-tbl in-tbl" aria-labelledby={title}>
          <thead className="e-visually-hidden">
            <tr>
              <th scope="col">{t.group}</th>
              <th scope="col">{t.median}</th>
              <th scope="col">{t.count}</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((group) => (
              <tr key={group.name}>
                <th scope="row">{group.name}</th>
                <td>
                  <span className="in-pace-value">
                    <Bar value={group.medianDays} max={max} />
                    <span className="e-num">{days(group.medianDays)}</span>
                  </span>
                </td>
                <td className="in-num e-num e-muted">{plural(group.openings, t.openings)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
      {few.length > 0 ? (
        <p className="e-muted in-pace-few">{interpolate(t.few, { groups: few.join(', ') })}</p>
      ) : null}
    </section>
  )
}

export function HiringPaceCard({ pace }: { pace: HiringPace }) {
  const [area, ...others] = pace.cuts
  return (
    <section className="e-card in-card" aria-labelledby="in-pace-title">
      <h2 id="in-pace-title" className="e-h2 in-h2">
        {t.title}
        <HelpTip label={t.title} text={interpolate(t.help, { minimum: pace.minimum })} />
      </h2>
      <div className="in-pace-facts">
        <p>
          <b className="e-num">{pace.medianDays === null ? t.closingFew : days(pace.medianDays)}</b>
          <span>{t.closing}</span>
          <span className="e-muted">
            {interpolate(plural(pace.openings, t.closingDetail), { year: pace.since.slice(0, 4) })}
          </span>
        </p>
        {pace.reply ? (
          <p>
            <b className="e-num">{days(pace.reply.medianDays)}</b>
            <span className="in-th-help">
              {t.reply}
              <HelpTip
                label={t.reply}
                text={interpolate(t.replyHelp, {
                  applications: pace.reply.applications.toLocaleString('pt-BR'),
                })}
              />
            </span>
            <span className="e-muted">{interpolate(t.replyDetail, { days: days(pace.reply.slowDays) })}</span>
          </p>
        ) : null}
      </div>
      <div className="in-pace-cuts">
        {area ? <PaceCut cut={area} /> : null}
        {others.length > 0 ? (
          <div className="in-pace-side">
            {others.map((cut) => (
              <PaceCut key={cut.key} cut={cut} />
            ))}
          </div>
        ) : null}
      </div>
      <section aria-labelledby="in-pace-slowest">
        <h3 className="in-h3" id="in-pace-slowest">
          {t.slowest}
        </h3>
        <ul className="in-pace-slowest">
          {pace.slowest.map((opening) => (
            <li key={opening.id}>
              <span>
                <Link to={`${historyPath}/${opening.id}`}>{opening.title}</Link>
                <span className="e-muted">
                  {[
                    opening.area,
                    interpolate(t.closedOn, {
                      date: formatCalendarDate(opening.closedAt.slice(0, 10), 'long'),
                    }),
                    opening.paused ? t.paused : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </span>
              <span className="e-num">{days(opening.days)}</span>
            </li>
          ))}
        </ul>
      </section>
    </section>
  )
}
