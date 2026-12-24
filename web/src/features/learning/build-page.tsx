import {
  ArrowDown,
  ArrowUp,
  CaretRight,
  ClipboardText,
  FileText,
  MonitorPlay,
  Path,
  Plus,
} from '@phosphor-icons/react'
import { useCallback, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { useResource } from '../../api/use-resource.js'
import { formatCalendarDate, interpolate, plural } from '../../i18n/format.js'
import { Button, ButtonLink } from '../../ui/button.js'
import { ConfirmPopover } from '../../ui/confirm-popover.js'
import { Dialog } from '../../ui/dialog.js'
import { ModelHead } from '../../ui/model-head.js'
import { ResourceView } from '../../ui/resource-view.js'
import { loadTrackTypes, type TrackType } from './api.js'
import {
  type BuildItem,
  discardDraft,
  type ItemKind,
  loadBuild,
  moveItem,
  onboardingType,
  publishTrack,
  removeItem,
  saveDetails,
  saveItem,
  type TrackBuild,
} from './build-api.js'
import { buildMessages } from './build-messages.js'
import { ContentList } from './content-list.js'
import type { TrackAudience } from './emails-api.js'
import { loadEmailBoard } from './emails-api.js'
import { ItemForm } from './item-form.js'
import { messages } from './messages.js'
import { type AudienceBoard, TrackForm } from './track-form.js'
import '../recruiting/my-openings.css'

const t = buildMessages.page

export const buildRoute = (trackId: string) => `/tracks/${encodeURIComponent(trackId)}/build`
export const previewRoute = (trackId: string) => `/tracks/${encodeURIComponent(trackId)}/preview`

const addKinds: ItemKind[] = ['video', 'material', 'survey', 'track']
const addIcons = { video: MonitorPlay, material: FileText, survey: ClipboardText, track: Path }

export function TrackCrumb({ items }: { items: { label: string; to?: string }[] }) {
  return (
    <header className="e-top">
      <nav aria-label={buildMessages.crumb} className="lr-crumb">
        <Link to="/tracks">{buildMessages.crumb}</Link>
        {items.map((item) => (
          <span key={item.label} className="lr-crumb-item">
            <CaretRight aria-hidden="true" />
            {item.to ? <Link to={item.to}>{item.label}</Link> : <span aria-current="page">{item.label}</span>}
          </span>
        ))}
      </nav>
    </header>
  )
}

export function audienceText(audience: TrackAudience, board: AudienceBoard): string {
  const names = buildMessages.form.audiences
  if (audience.kind === 'newcomers') {
    return `${names.newcomers}. ${interpolate(buildMessages.form.newcomersHint, {
      date: formatCalendarDate(audience.since, 'long'),
    })}`
  }
  if (audience.kind === 'teams') {
    return board.teams
      .filter((team) => audience.teamIds.includes(team.id))
      .map((team) => team.name)
      .join(', ')
  }
  if (audience.kind === 'positions') {
    return board.positions
      .filter((position) => audience.positionIds.includes(position.id))
      .map((position) => position.title)
      .join(', ')
  }
  return `${names[audience.kind]}.`
}

const titlesOf = (tracks: TrackBuild['linkable']) =>
  tracks
    .slice(0, 2)
    .map((track) => track.title)
    .join(', ')

type Editing = { kind: ItemKind; item: BuildItem | null }

const isItemKind = (kind: string): kind is ItemKind => (addKinds as string[]).includes(kind)

function PublishButton({ build, onPublish }: { build: TrackBuild; onPublish: () => Promise<void> }) {
  const [asking, setAsking] = useState(false)
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle')
  const publish = async () => {
    setState('busy')
    try {
      await onPublish()
    } catch {
      setState('failed')
    }
  }
  return (
    <ConfirmPopover
      open={asking}
      onOpenChange={setAsking}
      trigger={
        <Button variant="primary" disabled={build.items.length === 0}>
          {t.publish}
        </Button>
      }
      title={t.publishTitle}
      text={plural(build.people, t.publishText)}
      confirmLabel={t.publish}
      cancelLabel={buildMessages.cancel}
      busy={state === 'busy'}
      error={state === 'failed' ? buildMessages.failed : null}
      onConfirm={() => void publish()}
    />
  )
}

function DiscardButton({ onDiscard }: { onDiscard: () => Promise<void> }) {
  const [asking, setAsking] = useState(false)
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle')
  const discard = async () => {
    setState('busy')
    try {
      await onDiscard()
    } catch {
      setState('failed')
    }
  }
  return (
    <ConfirmPopover
      open={asking}
      onOpenChange={setAsking}
      trigger={
        <Button size="sm" variant="tertiary" className="lr-discard">
          {t.discard}
        </Button>
      }
      title={t.discardTitle}
      text={t.discardText}
      confirmLabel={t.discard}
      cancelLabel={buildMessages.cancel}
      tone="danger"
      busy={state === 'busy'}
      error={state === 'failed' ? buildMessages.failed : null}
      onConfirm={() => void discard()}
    />
  )
}

export function BuildView({
  build,
  types,
  board,
  failure = null,
  moving = false,
  onAdd,
  onEdit,
  onMove,
  onDetails,
  onPublish,
  onDiscard,
}: {
  build: TrackBuild
  types: readonly TrackType[]
  board: AudienceBoard
  failure?: string | null
  moving?: boolean
  onAdd: (kind: ItemKind) => void
  onEdit: (item: BuildItem) => void
  onMove: (item: BuildItem, by: -1 | 1) => void
  onDetails: () => void
  onPublish: () => Promise<void>
  onDiscard: () => Promise<void>
}) {
  const contents = plural(build.items.length, buildMessages.contents)
  const dated = build.type === onboardingType
  return (
    <div className="mo lr-build">
      <div className="lr-build-head">
        <ModelHead
          eyebrow={types.find((type) => type.id === build.type)?.name}
          title={build.title}
          summary={
            build.draft
              ? interpolate(t.draft, { contents })
              : interpolate(t.live, { contents, people: plural(build.people, t.people) })
          }
          actions={
            <>
              {build.items.length > 0 ? (
                <ButtonLink to={previewRoute(build.id)}>{t.preview}</ButtonLink>
              ) : null}
              {build.draft ? <PublishButton build={build} onPublish={onPublish} /> : null}
            </>
          }
        />
      </div>
      <div className="mo-main">
        {failure ? (
          <p className="e-field-error" role="alert">
            {failure}
          </p>
        ) : null}
        {build.items.length === 0 ? <p className="lr-build-empty">{t.empty}</p> : null}
        <ContentList
          type={build.type}
          items={build.items}
          aside={(item, { first, last }) => (
            <span className="lr-build-aside">
              {dated ? (
                <span className="lr-build-day">{interpolate(buildMessages.day, { day: item.day ?? 1 })}</span>
              ) : null}
              {first && last ? (
                <span className="lr-build-moves" />
              ) : (
                <span className="lr-build-moves">
                  <Button
                    size="sm"
                    variant="quiet"
                    disabled={first || moving}
                    aria-label={interpolate(t.up, { title: item.title })}
                    onClick={() => onMove(item, -1)}
                  >
                    <ArrowUp aria-hidden="true" />
                  </Button>
                  <Button
                    size="sm"
                    variant="quiet"
                    disabled={last || moving}
                    aria-label={interpolate(t.down, { title: item.title })}
                    onClick={() => onMove(item, 1)}
                  >
                    <ArrowDown aria-hidden="true" />
                  </Button>
                </span>
              )}
              <Button
                size="sm"
                variant="tertiary"
                aria-label={interpolate(t.editLabel, { title: item.title })}
                onClick={() => onEdit(item)}
              >
                {t.edit}
              </Button>
            </span>
          )}
        />
      </div>
      <aside className="mo-side lr-build-side">
        <section aria-labelledby="lr-build-add">
          <h3 className="lr-side-title" id="lr-build-add">
            {t.add}
          </h3>
          <ul className="lr-adds">
            {addKinds.map((kind) => {
              const Icon = addIcons[kind]
              const none = kind === 'track' && build.linkable.length === 0
              return (
                <li key={kind}>
                  <button type="button" className="lr-add" disabled={none} onClick={() => onAdd(kind)}>
                    <Icon aria-hidden="true" />
                    <span className="lr-add-text">
                      <span className="lr-add-title">{t.addKinds[kind].title}</span>
                      <span className="mo-muted">
                        {none
                          ? t.noTracks
                          : interpolate(t.addKinds[kind].hint, { titles: titlesOf(build.linkable) })}
                      </span>
                    </span>
                    <Plus aria-hidden="true" />
                  </button>
                </li>
              )
            })}
          </ul>
        </section>
        <section className="lr-who" aria-labelledby="lr-build-who">
          <h3 className="lr-side-title" id="lr-build-who">
            {t.who}
          </h3>
          <p className="mo-muted">
            {audienceText(build.audience, board)}
            {dated ? ` ${t.whoDays}` : null}
          </p>
          <Button size="sm" onClick={onDetails}>
            {t.change}
          </Button>
          {build.draft ? <DiscardButton onDiscard={onDiscard} /> : null}
        </section>
      </aside>
    </div>
  )
}

function Builder({
  initial,
  types,
  board,
}: {
  initial: TrackBuild
  types: readonly TrackType[]
  board: AudienceBoard
}) {
  const navigate = useNavigate()
  const [build, setBuild] = useState(initial)
  const [editing, setEditing] = useState<Editing | null>(null)
  const [detailing, setDetailing] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const [moving, setMoving] = useState(false)
  const typeList = types.some((type) => type.id === build.type)
    ? types
    : [...types, { id: build.type, name: build.type }]

  const move = async (item: BuildItem, by: -1 | 1) => {
    setMoving(true)
    setFailure(null)
    try {
      setBuild(await moveItem(build.id, item.id, by))
    } catch {
      setFailure(buildMessages.failed)
    } finally {
      setMoving(false)
    }
  }

  return (
    <>
      <BuildView
        build={build}
        types={types}
        board={board}
        failure={failure}
        moving={moving}
        onAdd={(kind) => setEditing({ kind, item: null })}
        onEdit={(item) => {
          if (isItemKind(item.kind)) setEditing({ kind: item.kind, item })
        }}
        onMove={(item, by) => void move(item, by)}
        onDetails={() => setDetailing(true)}
        onPublish={async () => setBuild(await publishTrack(build.id))}
        onDiscard={async () => {
          await discardDraft(build.id)
          navigate('/tracks')
        }}
      />
      <Dialog
        open={editing !== null}
        onClose={() => setEditing(null)}
        title={editing ? buildMessages.item.titles[editing.kind][editing.item ? 'edit' : 'add'] : ''}
        className="lr-dialog"
      >
        {editing ? (
          <ItemForm
            kind={editing.kind}
            item={editing.item}
            dated={build.type === onboardingType}
            tracks={build.linkable}
            uploads={build.uploads}
            save={async (input) => setBuild(await saveItem(build.id, editing.item?.id ?? null, input))}
            remove={async () => {
              if (editing.item) setBuild(await removeItem(build.id, editing.item.id))
            }}
            onClose={() => setEditing(null)}
          />
        ) : null}
      </Dialog>
      <Dialog
        open={detailing}
        onClose={() => setDetailing(false)}
        title={buildMessages.form.editTitle}
        className="lr-dialog"
      >
        {detailing ? (
          <TrackForm
            initial={{
              title: build.title,
              type: build.type,
              required: build.required,
              dueOn: build.dueOn,
              audience: build.audience,
            }}
            types={typeList}
            board={board}
            save={async (details) => {
              setBuild(await saveDetails(build.id, details))
              setDetailing(false)
            }}
            onClose={() => setDetailing(false)}
          />
        ) : null}
      </Dialog>
    </>
  )
}

export function BuildPage() {
  const { trackId = '' } = useParams()
  const load = useCallback(
    async (signal: AbortSignal) => {
      const [build, types, board] = await Promise.all([
        loadBuild(trackId)(signal),
        loadTrackTypes(signal),
        loadEmailBoard(signal),
      ])
      return { build, types, board }
    },
    [trackId],
  )
  const resource = useResource(load)
  return (
    <>
      <TrackCrumb items={resource.status === 'ready' ? [{ label: resource.data.build.title }] : []} />
      <div className="e-body">
        <ResourceView
          resource={resource}
          loading={messages.loading}
          shape="groups"
          heading
          error={{ title: buildMessages.loadError, ...messages.failure }}
        >
          {({ build, types, board }) => (
            <Builder key={build.id} initial={build} types={types} board={board} />
          )}
        </ResourceView>
      </div>
    </>
  )
}
