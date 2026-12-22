import { CaretRight, Phone } from '@phosphor-icons/react'
import { Link } from 'react-router'
import { ButtonLink } from '../../ui/button.js'
import { messages } from './messages.js'
import { ExampleDataTag } from './recruiting-context.js'

const text = messages.callBoard

export const callBoardPath = '/assessments/sales-call'
export const scenariosPath = `${callBoardPath}/scenarios`

const places = [
  { id: 'candidates', to: callBoardPath },
  { id: 'scenarios', to: scenariosPath },
] as const

export type CallPlace = (typeof places)[number]['id']

export function CallHeader({ place }: { place: CallPlace }) {
  return (
    <header className="e-top">
      <nav aria-label={messages.opening.breadcrumb} className="rc-crumb">
        <Link className="rc-crumb-link" to="/assessments">
          {messages.assessments.title}
        </Link>
        <CaretRight aria-hidden="true" />
        {place === 'candidates' ? (
          <span aria-current="page">{text.nav.title}</span>
        ) : (
          <>
            <Link className="rc-crumb-link" to={callBoardPath}>
              {text.nav.title}
            </Link>
            <CaretRight aria-hidden="true" />
            <span aria-current="page">{text.nav.places[place]}</span>
          </>
        )}
      </nav>
      <ExampleDataTag />
    </header>
  )
}

export function CallNav({ place }: { place: CallPlace }) {
  return (
    <nav className="rc-coding-nav" aria-label={text.nav.label}>
      {places.map(({ id, to }) => (
        <Link key={id} to={to} aria-current={id === place ? 'page' : undefined}>
          {text.nav.places[id]}
        </Link>
      ))}
    </nav>
  )
}

export function CallBoardLink() {
  return (
    <ButtonLink to={callBoardPath} size="sm" variant="tertiary">
      <Phone aria-hidden="true" />
      {text.action}
    </ButtonLink>
  )
}
