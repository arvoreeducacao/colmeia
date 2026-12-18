import { useCallback } from 'react'
import { useResource } from '../../api/use-resource.js'
import { HelpTip } from '../../ui/help-tip.js'
import { loadReferralFunnel, type ReferralFunnel } from './api.js'
import { referralMessages } from './messages.js'

const t = referralMessages.funnel

const number = (value: number) => value.toLocaleString('pt-BR')

const columns = ['referrals', 'applied', 'passedScreening', 'reachedInterview', 'hired'] as const

export function totalsOf(openings: ReferralFunnel) {
  const sum = (key: (typeof columns)[number]) => openings.reduce((total, row) => total + row[key], 0)
  return {
    referrals: sum('referrals'),
    applied: sum('applied'),
    passedScreening: sum('passedScreening'),
    hired: sum('hired'),
  }
}

export function ReferralFunnelView({ openings }: { openings: ReferralFunnel }) {
  const totals = totalsOf(openings)
  return (
    <section className="e-card in-card" aria-labelledby="ref-funnel-title">
      <h2 id="ref-funnel-title" className="e-h2 in-h2">
        {t.title}
        <HelpTip label={t.title} text={t.help} />
      </h2>
      <p className="e-muted">{t.lead}</p>
      {openings.length === 0 ? (
        <p className="e-muted">{t.none}</p>
      ) : (
        <>
          <dl className="ref-funnel-kpis">
            {(['referrals', 'applied', 'passedScreening', 'hired'] as const).map((key) => (
              <div key={key}>
                <dt>{t.kpis[key]}</dt>
                <dd className="e-num">{number(totals[key])}</dd>
              </div>
            ))}
          </dl>
          <div className="in-scroll">
            <table className="e-tbl in-tbl">
              <thead>
                <tr>
                  <th scope="col">{t.columns.opening}</th>
                  {columns.map((key) => (
                    <th key={key} scope="col" className="in-num">
                      {t.columns[key]}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {openings.map((row) => (
                  <tr key={row.openingId}>
                    <th scope="row">
                      {row.title}
                      {row.teamName ? <span className="ref-team">{row.teamName}</span> : null}
                    </th>
                    {columns.map((key) => (
                      <td key={key} className="in-num e-num">
                        {number(row[key])}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  )
}

export function ReferralFunnelCard() {
  const load = useCallback((signal: AbortSignal) => loadReferralFunnel(signal), [])
  const resource = useResource(load)
  if (resource.status === 'loading') return null
  if (resource.status === 'error') {
    return (
      <section className="e-card in-card" aria-labelledby="ref-funnel-title">
        <h2 id="ref-funnel-title" className="e-h2 in-h2">
          {t.title}
        </h2>
        <p className="e-muted">{t.failure}</p>
      </section>
    )
  }
  return <ReferralFunnelView openings={resource.data} />
}
