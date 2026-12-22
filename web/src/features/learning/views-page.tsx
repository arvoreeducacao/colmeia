import { Clock } from '@phosphor-icons/react'
import { useMemo } from 'react'
import { useParams } from 'react-router'
import { ApiError } from '../../api/fetch-json.js'
import { formatCalendarDate, interpolate } from '../../i18n/format.js'
import { EmptyState } from '../../ui/empty-state.js'
import { HelpTip } from '../../ui/help-tip.js'
import { ModelHead } from '../../ui/model-head.js'
import { ResourceView } from '../../ui/resource-view.js'
import { useReloadable } from '../time/use-reloadable.js'
import { TrackCrumb } from './build-page.js'
import { messages } from './messages.js'
import { MyTrackCrumb } from './my-tracks-page.js'
import { RemindButton } from './remind-button.js'
import { itemFacts } from './stages.js'
import { peopleRoute } from './training-page.js'
import {
  type ContentWatch,
  loadPersonViews,
  type PersonViews,
  remindTrack,
  type TrackReminders,
} from './visits-api.js'
import { visitsMessages } from './visits-messages.js'
import { moment, opensText, viewsSummary, watched, watchGroups } from './visits-view.js'
import '../recruiting/my-openings.css'
import './visits.css'

const t = visitsMessages

const localToday = (now: Date) => now.toLocaleDateString('en-CA')

function ContentLine({ content, now }: { content: ContentWatch; now: Date }) {
  const seen = watched(content)
  return (
    <li className="mo-row vw-row">
      <div className="mo-text">
        <h4 className="mo-title">{content.title}</h4>
        <p className="mo-muted">{itemFacts({ ...content, required: false })}</p>
      </div>
      <span className={content.opens > 0 ? 'vw-opens' : 'vw-opens mo-muted'}>{opensText(content, now)}</span>
      <span className="vw-time">
        {seen?.text}
        {seen?.share === null || seen === null ? null : (
          <span className="lr-bar" aria-hidden="true">
            <i style={{ width: `${seen.share}%` }} />
          </span>
        )}
      </span>
      <span className="mo-muted vw-last">{content.lastAt ? moment(content.lastAt, now) : null}</span>
    </li>
  )
}

export function PersonViewsView({
  views,
  own = false,
  now = new Date(),
  onRemind,
}: {
  views: PersonViews
  own?: boolean
  now?: Date
  onRemind?: () => Promise<TrackReminders>
}) {
  const first = views.person.name.trim().split(/\s+/)[0] ?? views.person.name
  const help = interpolate(t.help, { date: formatCalendarDate(views.countedSince, 'long') })
  const canRemind =
    onRemind !== undefined &&
    views.remindedOn !== localToday(now) &&
    views.contents.some((content) => content.state === 'now')
  return (
    <div className="mo vw">
      <div className="vw-head">
        <ModelHead
          title={own ? t.mine.title : views.person.name}
          summary={viewsSummary(views, own)}
          actions={
            canRemind && onRemind ? (
              <RemindButton
                label={t.remindOne}
                text={interpolate(t.remindPersonText, { name: first })}
                onRemind={onRemind}
              />
            ) : null
          }
        />
      </div>
      <div className="mo-main">
        {watchGroups(views.contents).map((group) => (
          <section key={group.id} aria-labelledby={`vw-${group.id}`}>
            <h3 className="mo-group-title vw-title" id={`vw-${group.id}`}>
              {t.person[group.id]}
              <HelpTip label={t.helpLabel} text={help} />
            </h3>
            <ul className="mo-list">
              {group.contents.map((content) => (
                <ContentLine key={content.lessonId} content={content} now={now} />
              ))}
            </ul>
          </section>
        ))}
      </div>
      <aside className="mo-side">
        <h3 className="lr-side-title">{t.person.who}</h3>
        <p className="vw-who">{own ? t.mine.whoText : interpolate(t.person.whoText, { name: first })}</p>
        {views.remindedOn ? (
          <p className="mo-muted">
            {views.remindedOn === localToday(now)
              ? t.remindedToday
              : interpolate(t.remindedOn, { date: formatCalendarDate(views.remindedOn, 'long') })}
          </p>
        ) : null}
      </aside>
    </div>
  )
}

export function PersonViewsPage({ own = false }: { own?: boolean }) {
  const { trackId = '', personId = '' } = useParams()
  const load = useMemo(() => loadPersonViews(trackId, own ? null : personId), [trackId, personId, own])
  const { resource } = useReloadable(() => load)
  const ready = resource.status === 'ready' ? resource.data : null
  const forbidden =
    resource.status === 'error' && resource.error instanceof ApiError && resource.error.status === 403
  return (
    <>
      {own ? (
        <MyTrackCrumb track={ready?.track ?? null} page={t.mine.title} />
      ) : (
        <TrackCrumb
          items={
            ready
              ? [
                  { label: ready.track.title, to: `/tracks/${encodeURIComponent(trackId)}` },
                  { label: t.person.crumb, to: peopleRoute(trackId) },
                  { label: ready.person.name },
                ]
              : []
          }
        />
      )}
      <div className="e-body">
        {forbidden ? (
          <EmptyState icon={Clock} title={t.person.forbidden.title} text={t.person.forbidden.text} />
        ) : (
          <ResourceView
            resource={resource}
            loading={messages.loading}
            shape="groups"
            error={{ title: own ? t.mine.loadError : t.person.loadError, ...messages.failure }}
          >
            {(views) => (
              <PersonViewsView
                views={views}
                own={own}
                onRemind={own ? undefined : () => remindTrack(trackId, personId)}
              />
            )}
          </ResourceView>
        )}
      </div>
    </>
  )
}
