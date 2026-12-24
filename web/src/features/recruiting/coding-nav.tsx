import { CaretRight } from '@phosphor-icons/react'
import { Link } from 'react-router'
import { useStrip } from '../../ui/strip.js'
import { messages } from './messages.js'
import { prepPath } from './prep-kit.js'
import { ExampleDataTag } from './recruiting-context.js'

const text = messages.codingBoard.nav

export const codingPath = '/assessments/coding'
export const codingSessionsPath = `${codingPath}/sessions`
export const codingInvitePath = `${codingPath}/invite`
export const codingEnvironmentPath = `${codingPath}/environment`
export const challengesPath = `${codingPath}/challenges`
export const challengePath = (id: string) => `${challengesPath}/${id}`

const places = [
  { id: 'overview', to: codingPath },
  { id: 'sessions', to: codingSessionsPath },
  { id: 'invite', to: codingInvitePath },
  { id: 'challenges', to: challengesPath },
  { id: 'prep', to: prepPath },
  { id: 'environment', to: codingEnvironmentPath },
] as const

export type CodingPlace = (typeof places)[number]['id']

export function CodingHeader({ place }: { place: CodingPlace }) {
  return (
    <header className="e-top">
      <nav aria-label={messages.opening.breadcrumb} className="rc-crumb">
        <Link className="rc-crumb-link" to="/assessments">
          {messages.assessments.title}
        </Link>
        <CaretRight aria-hidden="true" />
        {place === 'overview' ? (
          <span aria-current="page">{text.title}</span>
        ) : (
          <>
            <Link className="rc-crumb-link" to={codingPath}>
              {text.title}
            </Link>
            <CaretRight aria-hidden="true" />
            <span aria-current="page">{text.places[place]}</span>
          </>
        )}
      </nav>
      <ExampleDataTag />
    </header>
  )
}

export function CodingNav({ place }: { place: CodingPlace }) {
  const nav = useStrip<HTMLElement>(place)
  return (
    <nav ref={nav} className="rc-coding-nav" aria-label={text.label}>
      {places.map(({ id, to }) => (
        <Link key={id} to={to} aria-current={id === place ? 'page' : undefined}>
          {text.places[id]}
        </Link>
      ))}
    </nav>
  )
}
