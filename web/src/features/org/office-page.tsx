import { CaretRight, Door, MagnifyingGlass, MapTrifold, PencilSimple } from '@phosphor-icons/react'
import { lazy, Suspense, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router'
import type { OfficeMap } from '../../../../src/org/office.js'
import { useResource } from '../../api/use-resource.js'
import { interpolate, plural } from '../../i18n/format.js'
import { useSession } from '../../session/session-context.js'
import { PageHeader } from '../../shell/page-header.js'
import { Avatar } from '../../ui/avatar.js'
import { ButtonLink } from '../../ui/button.js'
import { ChoiceGroup } from '../../ui/choice-group.js'
import { EmptyState } from '../../ui/empty-state.js'
import { BusyBar, ResourceView } from '../../ui/resource-view.js'
import { DeskCard, FreeDesks, MyDeskSummary, MyDeskToast } from './desk-card.js'
import { type DeskPicking, FloorPlan, roomDetails } from './floor-plan.js'
import { loadOfficeMap } from './load-office-map.js'
import { messages } from './messages.js'
import type { OfficeViewer } from './my-desk.js'
import {
  findSeat,
  floorStats,
  type OfficeResult,
  type OfficeSelection,
  searchOffice,
} from './office-search.js'
import { type OfficeView, readOfficeView, rememberOfficeView } from './office-view.js'
import { canEditPlan, planEditorPath } from './plan-access.js'
import { PlanViewport } from './plan-viewport.js'
import { type MyDeskDeps, useMyDesk, useOfficeViewer } from './use-my-desk.js'

const Office3D = lazy(() => import('./office-3d.js'))

const text = messages.office

function resultKey(result: OfficeResult): string {
  return result.kind === 'person' ? result.desk.id : result.room.id
}

function resultSelection(result: OfficeResult): OfficeSelection {
  return result.kind === 'person'
    ? { kind: 'desk', id: result.desk.id }
    : { kind: 'room', id: result.room.id }
}

export function ResultItem({
  result,
  pressed,
  onPick,
  onThisFloor = false,
}: {
  result: OfficeResult
  pressed: boolean
  onPick: (result: OfficeResult) => void
  onThisFloor?: boolean
}) {
  const [name, details] =
    result.kind === 'person'
      ? [
          result.person.name,
          [result.person.teamName, interpolate(text.desk, { label: result.desk.label }), result.floor.name]
            .filter(Boolean)
            .join(' · '),
        ]
      : [
          result.room.name,
          onThisFloor
            ? roomDetails(result.room)
            : [text.room, roomDetails(result.room), result.floor.name].join(' · '),
        ]
  return (
    <li className="office-row">
      <button type="button" className="office-item" aria-pressed={pressed} onClick={() => onPick(result)}>
        {result.kind === 'person' ? (
          <Avatar name={result.person.name} personId={result.person.id} size="sm" />
        ) : (
          <span className="office-room-icon" aria-hidden="true">
            <Door />
          </span>
        )}
        <span className="office-item-text">
          <b>{name}</b>
          <small>{details}</small>
        </span>
      </button>
      {result.kind === 'person' ? (
        <Link
          className="office-go"
          to={`/people/${result.person.id}`}
          aria-label={interpolate(text.openPerson, { name })}
          title={interpolate(text.openPerson, { name })}
        >
          <CaretRight aria-hidden="true" />
        </Link>
      ) : null}
    </li>
  )
}

function EditPlanLink() {
  return (
    <ButtonLink to={planEditorPath}>
      <PencilSimple aria-hidden="true" />
      {text.editPlan}
    </ButtonLink>
  )
}

export function OfficeContent({
  map: loaded,
  viewer,
  canEdit = false,
  deps,
}: {
  map: OfficeMap
  viewer?: OfficeViewer
  canEdit?: boolean
  deps?: MyDeskDeps
}) {
  const desk = useMyDesk(loaded, viewer, deps)
  const { map } = desk
  const viewerId = viewer?.person.id
  const [floorId, setFloorId] = useState(
    () => (viewerId ? findSeat(loaded, viewerId)?.floor.id : undefined) ?? loaded.floors[0]?.id,
  )
  const [query, setQuery] = useState('')
  const [selection, setSelection] = useState<OfficeSelection | null>(null)
  const [fromList, setFromList] = useState(false)
  const main = useRef<HTMLDivElement>(null)
  const [view, setView] = useState<OfficeView>(readOfficeView)
  const picking = useMemo<DeskPicking>(
    () => ({
      viewerId,
      onPick: (deskId) => {
        setFromList(false)
        setSelection(deskId ? { kind: 'desk', id: deskId } : null)
      },
    }),
    [viewerId],
  )
  const floor = map.floors.find((candidate) => candidate.id === floorId) ?? map.floors[0]
  const searching = query.trim().length > 0
  const results = searchOffice(map, query)

  if (!floor) {
    return (
      <>
        <PageHeader title={text.title} actions={canEdit ? <EditPlanLink /> : null} />
        <div className="e-body">
          <EmptyState
            icon={MapTrifold}
            title={text.empty.title}
            text={canEdit ? text.empty.editorText : text.empty.text}
            action={canEdit ? <EditPlanLink /> : undefined}
          />
        </div>
      </>
    )
  }

  const showMap = () => main.current?.scrollIntoView({ block: 'nearest' })
  const pick = (result: OfficeResult) => {
    setFloorId(result.floor.id)
    setSelection(resultSelection(result))
    showMap()
  }
  const isPressed = (result: OfficeResult) => {
    const target = resultSelection(result)
    return selection?.kind === target.kind && selection.id === target.id
  }
  const roomResults: OfficeResult[] = floor.rooms.map((room) => ({ kind: 'room', floor, room }))
  const { desks, taken } = floorStats(floor)
  const floorDesks = floor.islands.flatMap((island) => island.desks)
  const hasReserved = floorDesks.some((item) => !item.person && (item.arriving || item.note?.trim()))
  const hasMine = Boolean(viewerId && floorDesks.some((item) => item.person?.id === viewerId))
  const selectedDeskId =
    selection?.kind === 'desk' && floorDesks.some((item) => item.id === selection.id) ? selection.id : null
  const showDesk = (deskId: string, nextFloorId: string) => {
    setFloorId(nextFloorId)
    setSelection({ kind: 'desk', id: deskId })
    showMap()
  }

  const deskCard = selectedDeskId ? (
    <DeskCard
      key={selectedDeskId}
      deskId={selectedDeskId}
      viewer={viewer}
      desk={desk}
      focusOnOpen={fromList}
      onClose={() => setSelection(null)}
    />
  ) : null
  const plan = (
    <PlanViewport key={floor.id} label={text.planPick} fill pannable overlay={deskCard}>
      <FloorPlan floor={floor} selection={selection} picking={picking} />
    </PlanViewport>
  )

  return (
    <>
      <PageHeader
        title={text.title}
        actions={canEdit ? <EditPlanLink /> : null}
        tools={
          <>
            {map.floors.length > 1 ? (
              <ChoiceGroup
                label={text.floors}
                choices={map.floors.map((option) => ({ id: option.id, label: option.name }))}
                value={floor.id}
                onChange={(id) => {
                  setFloorId(id)
                  setSelection(null)
                }}
              />
            ) : null}
            <ChoiceGroup
              label={text.view.label}
              className="office-view"
              choices={[
                { id: 'plan', label: text.view.plan },
                { id: 'scene', label: text.view.scene },
              ]}
              value={view}
              onChange={(next) => {
                rememberOfficeView(next)
                setView(next)
              }}
            />
          </>
        }
      />
      <div className="office">
        <div className="office-main" ref={main}>
          {view === 'scene' ? (
            <Suspense
              fallback={
                <>
                  {plan}
                  <BusyBar />
                </>
              }
            >
              <Office3D
                floor={floor}
                selection={selection}
                picking={picking}
                overlay={deskCard}
                onUnavailable={() => setView('plan')}
              />
            </Suspense>
          ) : (
            plan
          )}
          <ul
            className={view === 'scene' ? 'office-legend is-scene' : 'office-legend'}
            aria-label={text.legend.label}
          >
            {desks > 0 ? (
              <>
                <li>
                  <span className="office-key" aria-hidden="true" />
                  {text.legend.free}
                </li>
                <li>
                  <span className="office-key is-taken" aria-hidden="true" />
                  {text.legend.taken}
                </li>
              </>
            ) : null}
            {hasReserved ? (
              <li>
                <span className="office-key is-reserved" aria-hidden="true" />
                {text.legend.reserved}
              </li>
            ) : null}
            {hasMine ? (
              <li>
                <span className="office-key is-mine" aria-hidden="true" />
                {text.legend.mine}
              </li>
            ) : null}
            <li>
              <span className="office-key is-selected" aria-hidden="true" />
              {text.legend.selected}
            </li>
            {view === 'scene' ? (
              <li className="office-hint">
                <span>{text.scene.hint}</span>
                <span>{text.scene.touchHint}</span>
              </li>
            ) : null}
          </ul>
        </div>
        <aside className="office-side">
          <label className="org-search office-search">
            <MagnifyingGlass aria-hidden="true" />
            <span className="e-visually-hidden">{text.search}</span>
            <input
              type="search"
              placeholder={text.search}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
          <p className="e-visually-hidden" role="status">
            {searching ? plural(results.length, text.results) : ''}
          </p>
          {viewer && !searching ? (
            <MyDeskSummary map={map} viewer={viewer} desk={desk} onShow={showDesk} />
          ) : null}
          {searching ? (
            results.length > 0 ? (
              <ul className="office-list">
                {results.map((result) => (
                  <ResultItem
                    key={resultKey(result)}
                    result={result}
                    pressed={isPressed(result)}
                    onPick={pick}
                  />
                ))}
              </ul>
            ) : (
              <p className="office-note">{interpolate(text.noResults, { query: query.trim() })}</p>
            )
          ) : (
            <>
              <h2 className="office-h">
                {text.roomsHere}
                <span className="e-num">{floor.rooms.length}</span>
              </h2>
              {roomResults.length > 0 ? (
                <ul className="office-list">
                  {roomResults.map((result) => (
                    <ResultItem
                      key={resultKey(result)}
                      result={result}
                      pressed={isPressed(result)}
                      onPick={pick}
                      onThisFloor
                    />
                  ))}
                </ul>
              ) : (
                <p className="office-note">{text.noRooms}</p>
              )}
              {desks > 0 ? (
                <>
                  <h2 className="office-h">
                    {text.desksHere}
                    <span className="e-num">
                      {interpolate(plural(taken, text.desksTaken), { total: String(desks) })}
                    </span>
                  </h2>
                  <FreeDesks
                    floor={floor}
                    selectedId={selectedDeskId}
                    onPick={(deskId) => {
                      setFromList(true)
                      setSelection({ kind: 'desk', id: deskId })
                      showMap()
                    }}
                  />
                </>
              ) : null}
            </>
          )}
        </aside>
      </div>
      <MyDeskToast desk={desk} />
    </>
  )
}

export function OfficePage() {
  return <OfficeScreen canEdit={canEditPlan(useSession())} />
}

export function MyOfficePage() {
  return <OfficeScreen canEdit={false} />
}

function OfficeScreen({ canEdit }: { canEdit: boolean }) {
  const viewer = useOfficeViewer()
  const map = useResource(loadOfficeMap)
  if (map.status === 'ready') return <OfficeContent map={map.data} viewer={viewer} canEdit={canEdit} />
  return (
    <>
      <PageHeader title={text.title} />
      <div className="e-body">
        <ResourceView resource={map} loading={text.loading} shape="plan" error={text.error}>
          {() => null}
        </ResourceView>
      </div>
    </>
  )
}
