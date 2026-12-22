import { ArrowSquareOut } from '@phosphor-icons/react'
import { interpolate } from '../../i18n/format.js'
import type { LinkContract, LinkPlace, OwnLinks } from './api.js'
import { quickLinksMessages as t } from './messages.js'

export const contractNames = (contracts: readonly LinkContract[]) =>
  contracts.map((contract) => t.contracts[contract]).join(t.and)

export const linksIn = (own: OwnLinks | null, place: LinkPlace) =>
  own?.links.filter((link) => link.place === place) ?? []

export function OwnLinksGroup({ own, place }: { own: OwnLinks | null; place: LinkPlace }) {
  const links = linksIn(own, place)
  if (!own || links.length === 0) return null
  return (
    <section className="mo-group" aria-labelledby={`ql-${place}`}>
      <h3 className="mo-group-title ql-title" id={`ql-${place}`}>
        {t[place]}
        {place === 'benefits' && own.contract ? (
          <span className="ql-for">
            {interpolate(t.forContract, { contract: t.contracts[own.contract] })}
          </span>
        ) : null}
      </h3>
      <ul className="mo-list">
        {links.map((link) => (
          <li key={link.id} className="mo-row ql-row">
            <div className="mo-text">
              <h4 className="mo-title">
                <a className="mo-title-link" href={link.url} target="_blank" rel="noreferrer noopener">
                  {link.title}
                  <span className="e-visually-hidden"> {t.newTab}</span>
                </a>
              </h4>
              {link.note ? <p className="mo-muted">{link.note}</p> : null}
              {own.contract === null && link.contracts.length > 0 ? (
                <p className="mo-muted">
                  {interpolate(t.forContracts, { contracts: contractNames(link.contracts) })}
                </p>
              ) : null}
            </div>
            <span className="e-btn e-btn-tertiary mo-action" aria-hidden="true">
              {t.open}
              <ArrowSquareOut />
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}
