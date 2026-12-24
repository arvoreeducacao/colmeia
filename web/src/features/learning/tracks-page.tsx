import {
  CaretRight,
  ChatsCircle,
  EnvelopeSimple,
  FishSimple,
  ListChecks,
  Path,
  PencilSimple,
  Plus,
  UsersThree,
} from '@phosphor-icons/react'
import { useState } from 'react'
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router'
import { useResource } from '../../api/use-resource.js'
import { interpolate, normalize, plural } from '../../i18n/format.js'
import type { Session } from '../../session/session.js'
import { useSession } from '../../session/session-context.js'
import { PageHeader } from '../../shell/page-header.js'
import { Button, ButtonLink } from '../../ui/button.js'
import { Dialog } from '../../ui/dialog.js'
import { EmptyState } from '../../ui/empty-state.js'
import { FilterTabs } from '../../ui/filter-tabs.js'
import { HelpTip } from '../../ui/help-tip.js'
import { ListEmpty } from '../../ui/list-empty.js'
import { ListLink, useListSearch, useUrlFilters } from '../../ui/list-link.js'
import { ModelHead } from '../../ui/model-head.js'
import { ResourceView } from '../../ui/resource-view.js'
import { SearchField } from '../../ui/search-field.js'
import { useReloadable } from '../time/use-reloadable.js'
import { loadOverview, loadTrackTypes, type OverviewStep, type TrackOverview, type TrackType } from './api.js'
import { assistantMessages } from './assistant-messages.js'
import { createDraft, onboardingType } from './build-api.js'
import { buildMessages } from './build-messages.js'
import { buildRoute } from './build-page.js'
import { ContentList } from './content-list.js'
import { contentMessages } from './content-messages.js'
import { emailBoardMessages } from './email-board-messages.js'
import { emailMessages } from './email-messages.js'
import { type EmailBoard, loadEmailBoard } from './emails-api.js'
import { KindIcon, UnitIcon } from './icons.js'
import { messages } from './messages.js'
import { trackRoute } from './my-tracks-page.js'
import { surveyRoute } from './survey-api.js'
import { surveyMessages } from './survey-messages.js'
import { EmailsPanel, emailStepTitle, emailTiming } from './track-emails.js'
import { TrackForm } from './track-form.js'
import { audienceLabel, audienceName, groupByType, securityTrackId, withDue } from './track-view.js'
import { peopleRoute } from './training-page.js'
import '../recruiting/my-openings.css'

export const canManageTracks = (session: Session) =>
  session.roles.some((role) => role === 'people_team' || role === 'admin')
export const editTrackRoute = (trackId: string) => `/tracks/${encodeURIComponent(trackId)}/edit`
export const tracksRoute = '/tracks'
export const trackPageRoute = (trackId: string) => `${tracksRoute}/${encodeURIComponent(trackId)}`

function Completion({ track }: { track: TrackOverview }) {
  const { done, not_started: notStarted } = track.stages
  return (
    <div className="lr-proof-strip">
      <p className="lr-proof-strip-text">
        <UsersThree aria-hidden="true" />
        {interpolate(messages.proof.summary, {
          done,
          total: track.people,
          verb: plural(done, messages.proof.concluded),
        })}
      </p>
      <span className="lr-proof-strip-links">
        {notStarted > 0 ? (
          <Link className="lr-proof-link" to={`${peopleRoute(track.id)}?filter=not_started`}>
            {plural(notStarted, messages.proof.legend.not_started)}
          </Link>
        ) : null}
        <Link className="lr-proof-link" to={peopleRoute(track.id)}>
          {messages.proof.open}
        </Link>
      </span>
    </div>
  )
}

function StepRow({
  step,
  track,
  board,
}: {
  step: OverviewStep
  track: TrackOverview
  board: EmailBoard | null
}) {
  if (step.kind === 'email') {
    const Icon = step.email.type === 'bait' ? FishSimple : EnvelopeSimple
    const detail = emailStepTitle(step, board?.scenarios)
    const title = step.title.trim()
    const blocked = step.email.type === 'plain' && board !== null && !board.sending.plainReady
    return (
      <li className="lr-lesson lr-step-email">
        <Icon aria-hidden="true" className="lr-lesson-icon" />
        <span className="lr-lesson-title">
          {title || detail}
          {title ? <small className="lr-step-detail">{detail}</small> : null}
        </span>
        <span className="lr-kind">{emailMessages.steps[step.email.type]}</span>
        <span className={blocked ? 'lr-cases lr-step-blocked' : 'lr-cases'}>
          {blocked
            ? emailMessages.steps.noSender
            : track.emails
              ? emailTiming(track, step.id, track.emails.plan)
              : null}
        </span>
      </li>
    )
  }
  return (
    <li className="lr-lesson">
      <KindIcon kind={step.kind} className="lr-lesson-icon" />
      <span className="lr-lesson-title">{step.title}</span>
      <span className="lr-kind">{messages.kinds[step.kind]}</span>
      <span className="lr-cases">
        {step.minutes === null ? plural(step.cases, messages.cases) : plural(step.minutes, messages.minutes)}
      </span>
    </li>
  )
}

function Units({ track, board }: { track: TrackOverview; board: EmailBoard | null }) {
  if (track.units.length === 0) return <p className="e-muted">{messages.overview.noUnits}</p>
  let number = 0
  return track.units.map((unit) => {
    const lessons = unit.steps.some((step) => step.kind !== 'email')
    if (lessons) number += 1
    return (
      <article key={unit.id} className="lr-unit">
        <header className="lr-unit-head">
          <UnitIcon icon={unit.icon} className="lr-unit-icon" />
          <h3 className="lr-unit-title">
            {lessons ? interpolate(messages.overview.unit, { number, title: unit.title }) : unit.title}
          </h3>
          {lessons ? (
            <span
              className="lr-unit-progress"
              title={interpolate(messages.overview.progress, { value: unit.progress })}
            >
              {unit.progress}%
            </span>
          ) : null}
        </header>
        <ul className="lr-lessons">
          {unit.steps.map((step) => (
            <StepRow key={step.id} step={step} track={track} board={board} />
          ))}
        </ul>
      </article>
    )
  })
}

function contentsOf(track: TrackOverview): string {
  if (!track.hasLessons && !track.draft) {
    return track.emails
      ? plural(track.emails.steps, emailMessages.editor.emails)
      : messages.overview.withoutLessons
  }
  const lessons = plural(
    track.units.reduce((sum, unit) => sum + unit.lessons.length, 0),
    track.order === 'free' ? buildMessages.contents : messages.lessons,
  )
  if (track.draft) return interpolate(buildMessages.draftRow, { contents: lessons.toLowerCase() })
  return withDue(track.required ? `${messages.requiredTrack} · ${lessons}` : lessons, track.dueOn)
}

function Progress({ track }: { track: TrackOverview }) {
  if (track.draft) return <span className="lr-row-progress">{buildMessages.notPublished}</span>
  if (!track.hasLessons) {
    return (
      <span className="lr-row-progress">
        {track.emails
          ? interpolate(messages.overview.sends, {
              status: emailMessages.panel.status[track.emails.status].toLowerCase(),
            })
          : null}
      </span>
    )
  }
  const { done } = track.stages
  const share = track.people === 0 ? 0 : Math.round((100 * done) / track.people)
  return (
    <span className="lr-row-progress">
      {interpolate(messages.proof.summary, {
        done,
        total: track.people,
        verb: plural(done, messages.proof.concluded),
      })}
      <span className="lr-bar" aria-hidden="true">
        <i style={{ width: `${share}%` }} />
      </span>
    </span>
  )
}

function TrackRow({ track }: { track: TrackOverview }) {
  return (
    <li className="mo-row lr-row">
      <div className="mo-text">
        <h4 className="mo-title">
          <ListLink
            className="mo-title-link"
            to={track.draft ? buildRoute(track.id) : trackPageRoute(track.id)}
          >
            {track.title}
          </ListLink>
        </h4>
        <p className="mo-muted">{contentsOf(track)}</p>
      </div>
      <span className="mo-muted">{audienceName(track)}</span>
      <Progress track={track} />
      <CaretRight className="lr-row-caret" aria-hidden="true" />
    </li>
  )
}

const allTypes = 'all'

export function TracksOverview({
  tracks,
  types,
}: {
  tracks: readonly TrackOverview[]
  types: readonly TrackType[]
}) {
  const [{ type, q }, setFilters] = useUrlFilters({ type: allTypes, q: '' })
  const current = types.some((item) => item.id === type) ? type : allTypes
  const needle = normalize(q)
  const groups = groupByType(
    tracks.filter((track) => normalize(track.title).includes(needle)),
    types,
  ).filter((group) => current === allTypes || group.type.id === current)
  if (tracks.length === 0) {
    return (
      <EmptyState icon={Path} title={messages.overview.empty.title} text={messages.overview.empty.text} />
    )
  }
  return (
    <div className="lr-types">
      <div className="lr-types-bar">
        <FilterTabs
          label={messages.overview.typesLabel}
          value={current}
          onChange={(next) => setFilters({ type: next })}
          tabs={[
            { id: allTypes, label: messages.overview.allTypes, count: tracks.length },
            ...types.map((item) => ({
              id: item.id,
              label: item.name,
              count: tracks.filter((track) => track.type === item.id).length,
            })),
          ]}
        />
        <SearchField
          label={messages.overview.search}
          value={q}
          onChange={(next) => setFilters({ q: next })}
        />
      </div>
      {groups.length === 0 ? (
        <ListEmpty
          title={
            needle
              ? interpolate(messages.overview.noMatch, { query: q.trim() })
              : messages.overview.noneOfType
          }
          clears="search"
          onClear={needle ? () => setFilters({ q: '' }) : undefined}
        />
      ) : null}
      {groups.map((group) => (
        <section key={group.type.id} className="mo-group" aria-labelledby={`lr-type-${group.type.id}`}>
          <h3 className="mo-group-title lr-type-title" id={`lr-type-${group.type.id}`}>
            {group.type.name}
          </h3>
          <ul className="mo-list">
            {group.tracks.map((track) => (
              <TrackRow key={track.id} track={track} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}

export function overviewSummary(tracks: readonly TrackOverview[]): string {
  const required = tracks.filter((track) => track.required && !track.draft).length
  const count = plural(tracks.length, messages.overview.count)
  return required > 0 ? `${count}, ${plural(required, messages.overview.requiredCount)}.` : `${count}.`
}

const loadTracks = async (signal: AbortSignal) => {
  const [tracks, types] = await Promise.all([loadOverview(signal), loadTrackTypes(signal)])
  return { tracks, types }
}

const loadChoices = async (signal: AbortSignal) => {
  const [types, board] = await Promise.all([loadTrackTypes(signal), loadEmailBoard(signal)])
  return { types, board }
}

function NewTrack({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate()
  const resource = useResource(loadChoices)
  return (
    <ResourceView
      resource={resource}
      loading={messages.loading}
      shape="form"
      error={{ title: buildMessages.loadError, ...messages.failure }}
    >
      {({ types, board }) => (
        <TrackForm
          initial={null}
          types={types}
          board={board}
          save={async (details) => {
            const { id } = await createDraft(details)
            navigate(buildRoute(id))
          }}
          onClose={onClose}
        />
      )}
    </ResourceView>
  )
}

export function TracksPage() {
  const [params] = useSearchParams()
  const resource = useResource(loadTracks)
  const [creating, setCreating] = useState(false)
  const requested = params.get('track')
  if (requested) return <Navigate to={trackPageRoute(requested)} replace />
  return (
    <>
      <PageHeader
        title={messages.overview.title}
        actions={
          <Button onClick={() => setCreating(true)}>
            <Plus aria-hidden="true" />
            {emailMessages.newTrack}
          </Button>
        }
      />
      <div className="e-body">
        <ModelHead
          eyebrow={messages.overview.eyebrow}
          title={messages.overview.title}
          pending={resource.status === 'loading'}
          summary={resource.status === 'ready' ? overviewSummary(resource.data.tracks) : undefined}
        />
        <ResourceView
          resource={resource}
          loading={messages.loading}
          shape="groups"
          tabs
          error={{ title: messages.overview.loadError, ...messages.failure }}
        >
          {({ tracks, types }) => <TracksOverview tracks={tracks} types={types} />}
        </ResourceView>
      </div>
      <Dialog
        open={creating}
        onClose={() => setCreating(false)}
        title={buildMessages.form.newTitle}
        className="lr-dialog"
      >
        {creating ? <NewTrack onClose={() => setCreating(false)} /> : null}
      </Dialog>
    </>
  )
}

const contentsIn = (track: TrackOverview) =>
  track.units.flatMap((unit) => unit.steps).flatMap((step) => (step.kind === 'email' ? [] : [step]))

const contentAside =
  (track: TrackOverview, readsSurveys: boolean) =>
  (item: { id: string; title: string; kind: string; day: number | null }) => (
    <span className="lr-build-aside">
      {track.type === onboardingType ? (
        <span className="mo-muted">{interpolate(buildMessages.day, { day: item.day ?? 1 })}</span>
      ) : null}
      {readsSurveys && item.kind === 'survey' ? (
        <ButtonLink
          size="sm"
          to={surveyRoute(track.id, item.id)}
          aria-label={interpolate(surveyMessages.report.openLabel, { title: item.title })}
        >
          {surveyMessages.report.open}
        </ButtonLink>
      ) : null}
    </span>
  )

export function TrackView({
  track,
  typeName,
  board = null,
  readsSurveys = false,
  onChanged = () => {},
}: {
  track: TrackOverview
  typeName?: string
  board?: EmailBoard | null
  readsSurveys?: boolean
  onChanged?: () => void
}) {
  return (
    <>
      <ModelHead
        eyebrow={typeName}
        title={track.title}
        summary={
          track.hasLessons ? (
            <>
              {audienceLabel(track)} · {interpolate(messages.overview.progress, { value: track.progress })}
              <HelpTip label={messages.overview.progressLabel} text={messages.overview.progressHelp} />
            </>
          ) : (
            audienceLabel(track)
          )
        }
        actions={
          <>
            <ButtonLink to={`${trackPageRoute(track.id)}/emails`}>
              <EnvelopeSimple aria-hidden="true" />
              {emailBoardMessages.open}
            </ButtonLink>
            {track.id === securityTrackId ? (
              <>
                <ButtonLink to={`${trackPageRoute(track.id)}/questions`}>
                  <ChatsCircle aria-hidden="true" />
                  {assistantMessages.questions.open}
                </ButtonLink>
                <ButtonLink to={`${trackPageRoute(track.id)}/content`}>
                  <ListChecks aria-hidden="true" />
                  {contentMessages.open}
                </ButtonLink>
              </>
            ) : null}
            <ButtonLink to={track.order === 'free' ? buildRoute(track.id) : editTrackRoute(track.id)}>
              <PencilSimple aria-hidden="true" />
              {emailMessages.editTrack}
            </ButtonLink>
          </>
        }
      />
      <div className="lr-track-page">
        {track.hasLessons ? <Completion track={track} /> : null}
        {track.emails ? (
          <EmailsPanel
            trackId={track.id}
            emails={track.emails}
            sending={board?.sending ?? null}
            afterLessons={track.hasLessons}
            onChanged={onChanged}
          />
        ) : null}
        {track.order === 'free' ? (
          <ContentList
            type={track.type}
            items={contentsIn(track)}
            aside={contentAside(track, readsSurveys)}
          />
        ) : (
          <Units track={track} board={board} />
        )}
      </div>
    </>
  )
}

export function TrackPage() {
  const { trackId = '' } = useParams()
  if (!canManageTracks(useSession())) return <Navigate to={trackRoute(trackId)} replace />
  return <ManagedTrackPage trackId={trackId} />
}

function ManagedTrackPage({ trackId }: { trackId: string }) {
  const { resource, reload } = useReloadable(() => loadTracks)
  const board = useResource(loadEmailBoard)
  const search = useListSearch()
  const readsSurveys = useSession().roles.includes('people_team')
  return (
    <>
      <PageHeader
        title={messages.overview.title}
        actions={<ButtonLink to={`${tracksRoute}${search}`}>{emailMessages.backToTracks}</ButtonLink>}
      />
      <div className="e-body">
        <ResourceView
          resource={resource}
          loading={messages.loading}
          shape="groups"
          heading
          error={{ title: messages.overview.loadError, ...messages.failure }}
        >
          {({ tracks, types }) => {
            const track = tracks.find((item) => item.id === trackId)
            if (track?.draft) return <Navigate to={buildRoute(track.id)} replace />
            return track ? (
              <TrackView
                key={track.id}
                track={track}
                typeName={types.find((type) => type.id === track.type)?.name}
                board={board.status === 'ready' ? board.data : null}
                readsSurveys={readsSurveys}
                onChanged={reload}
              />
            ) : (
              <EmptyState
                icon={Path}
                title={messages.overview.notFound.title}
                text={messages.overview.notFound.text}
              />
            )
          }}
        </ResourceView>
      </div>
    </>
  )
}
