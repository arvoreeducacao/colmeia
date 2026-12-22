import { ArrowSquareOut, Tray } from '@phosphor-icons/react'
import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router'
import { useResource } from '../../api/use-resource.js'
import { interpolate, plural } from '../../i18n/format.js'
import { pageTitle } from '../../shell/page-header.js'
import { EmptyState } from '../../ui/empty-state.js'
import { ResourceView } from '../../ui/resource-view.js'
import { StatusDot } from '../../ui/status-dot.js'
import { loadOwnDoor } from '../own-exit/api.js'
import { ownExitMessages } from '../own-exit/messages.js'
import { loadOwnLinks, type OwnLinks } from '../quick-links/api.js'
import { linksIn, OwnLinksGroup } from '../quick-links/own-links.js'
import { formatDay } from '../recruiting/format.js'
import { MineLoading } from '../recruiting/my-openings-page.js'
import { loadPeopleRequests, type OwnRequest, type PeopleRequests } from './api.js'
import { peopleRequestsMessages as t } from './messages.js'

export const waitingOnYou = (requests: readonly OwnRequest[]) =>
  requests.filter((request) => request.waitingOnYou)

function AskLink({ url }: { url: string }) {
  return (
    <a className="e-btn e-btn-primary" href={url} target="_blank" rel="noreferrer noopener">
      {t.ask}
      <ArrowSquareOut aria-hidden="true" />
      <span className="e-visually-hidden">{t.newTab}</span>
    </a>
  )
}

function RequestRow({ request }: { request: OwnRequest }) {
  return (
    <li className="mo-row">
      <div className="mo-text">
        <p className="mo-eyebrow">
          {interpolate(t.askedOn, { id: request.id, date: formatDay(request.createdAt) })}
        </p>
        <h4 className="mo-title">
          <a className="mo-title-link" href={request.url} target="_blank" rel="noreferrer noopener">
            {request.title}
            <span className="e-visually-hidden"> {t.newTab}</span>
          </a>
        </h4>
        {request.stageLabel && !request.waitingOnYou ? (
          <ul className="mo-facts">
            <li className="mo-fact is-strong">
              <StatusDot status="info" />
              {request.stageLabel}
            </li>
          </ul>
        ) : null}
      </div>
      <span
        className={`e-btn mo-action ${request.waitingOnYou ? 'e-btn-default' : 'e-btn-tertiary'}`}
        aria-hidden="true"
      >
        {request.waitingOnYou ? t.reply : t.see}
      </span>
    </li>
  )
}

function Group({ title, requests }: { title: string; requests: readonly OwnRequest[] }) {
  if (requests.length === 0) return null
  return (
    <section className="mo-group">
      <h3 className="mo-group-title ql-title">
        {title}
        <span className="e-num">{requests.length}</span>
      </h3>
      <ul className="mo-list">
        {requests.map((request) => (
          <RequestRow key={request.id} request={request} />
        ))}
      </ul>
    </section>
  )
}

function OwnExitLink() {
  return (
    <p className="pr-exit">
      <Link className="pr-exit-link" to="/me/exit">
        {ownExitMessages.link}
      </Link>
    </p>
  )
}

export function PeopleRequestsView({
  data,
  links = null,
  exit = false,
}: {
  data: PeopleRequests
  links?: OwnLinks | null
  exit?: boolean
}) {
  const { board, requests } = data
  const benefits = linksIn(links, 'benefits').length > 0
  if (!board && !benefits) return <EmptyState icon={Tray} title={t.off} />
  const waiting = waitingOnYou(requests)
  return (
    <div className="mo">
      <header className="mo-head">
        <p className="mo-eyebrow">{t.eyebrow}</p>
        <h2 className="mo-h1">{t.title}</h2>
        {board && (benefits || requests.length > 0) ? (
          <div className="mo-summary-row">
            <p className="mo-summary">
              <b>{plural(requests.length, t.open)}</b>
              {plural(waiting.length, t.waiting)}
            </p>
            <AskLink url={board.newRequestUrl} />
          </div>
        ) : null}
      </header>
      {board && requests.length === 0 && !benefits ? (
        <div className="mo-empty">
          <EmptyState icon={Tray} title={t.empty} action={<AskLink url={board.newRequestUrl} />} />
          {exit ? <OwnExitLink /> : null}
        </div>
      ) : (
        <div className="mo-main">
          <OwnLinksGroup own={links} place="benefits" />
          <Group title={t.groups.waiting} requests={waiting} />
          <Group title={t.groups.people} requests={requests.filter((request) => !request.waitingOnYou)} />
          {exit ? <OwnExitLink /> : null}
        </div>
      )}
      {board?.description ? (
        <aside className="mo-side" aria-label={t.what}>
          <h3 className="mo-side-title">{t.what}</h3>
          <p className="pr-what">{board.description}</p>
        </aside>
      ) : null}
    </div>
  )
}

export function PeopleRequestsPage() {
  const [round, setRound] = useState(0)
  const load = useCallback(
    (signal: AbortSignal) => {
      void round
      return loadPeopleRequests(signal)
    },
    [round],
  )
  const resource = useResource(load)
  const links = useResource(loadOwnLinks)
  const door = useResource(loadOwnDoor)

  useEffect(() => {
    document.title = pageTitle(t.title)
    const refresh = () => {
      if (document.visibilityState === 'visible') setRound((current) => current + 1)
    }
    document.addEventListener('visibilitychange', refresh)
    return () => document.removeEventListener('visibilitychange', refresh)
  }, [])

  return (
    <>
      <header className="e-top">
        <span className="rc-crumb" aria-current="page">
          {t.title}
        </span>
      </header>
      <div className="e-body">
        {resource.status === 'loading' ? (
          <MineLoading eyebrow={t.eyebrow} title={t.title} label={t.loading} />
        ) : (
          <ResourceView resource={resource} loading={t.loading} shape="groups" error={t.failure}>
            {(data) => (
              <PeopleRequestsView
                data={data}
                links={links.status === 'ready' ? links.data : null}
                exit={door.status === 'ready' && (door.data.open || door.data.asked)}
              />
            )}
          </ResourceView>
        )}
      </div>
    </>
  )
}
