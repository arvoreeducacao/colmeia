import { CaretRight, Door, MagnifyingGlass, MapTrifold, PencilSimple } from '@phosphor-icons/react'
import { useState } from 'react'
import { Link } from 'react-router'
import type { OfficeMap } from '../../../../src/org/office.js'
import { useResource } from '../../api/use-resource.js'
import { interpolate, plural } from '../../i18n/format.js'
import { useSession } from '../../session/session-context.js'
import { PageHeader } from '../../shell/page-header.js'
import { Avatar } from '../../ui/avatar.js'
import { ButtonLink } from '../../ui/button.js'
import { EmptyState } from '../../ui/empty-state.js'
import { ResourceView } from '../../ui/resource-view.js'
import { FloorPlan, roomDetails } from './floor-plan.js'
import { loadOfficeMap } from './load-office-map.js'
import { canEditPlan, planEditorPath } from './plan-access.js'
import { messages } from './messages.js'
import { PlanViewport } from './plan-viewport.js'
import {
  findSeat,
  floorStats,
  type OfficeResult,
  type OfficeSelection,
  searchOffice,
} from './office-search.js'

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
          <Avatar name={result.person.name} size="sm" />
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
  map,
  viewerId,
  canEdit = false,
}: {
  map: OfficeMap
  viewerId?: string
  canEdit?: boolean
}) {
  const [floorId, setFloorId] = useState(
    () => (viewerId ? findSeat(map, viewerId)?.floor.id : undefined) ?? map.floors[0]?.id,
  )
  const [query, setQuery] = useState('')
  const [selection, setSelection] = useState<OfficeSelection | null>(null)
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

  const pick = (result: OfficeResult) => {
    setFloorId(result.floor.id)
    setSelection(resultSelection(result))
  }
  const isPressed = (result: OfficeResult) => {
    const target = resultSelection(result)
    return selection?.kind === target.kind && selection.id === target.id
  }
  const roomResults: OfficeResult[] = floor.rooms.map((room) => ({ kind: 'room', floor, room }))
  const { desks, taken } = floorStats(floor)
  const hasReserved = floor.islands.some((island) => island.desks.some((desk) => desk.note && !desk.person))

  return (
    <>
      <PageHeader
        title={text.title}
        actions={
          <>
            {map.floors.length > 1 ? (
              <fieldset className="e-seg">
                <legend className="e-visually-hidden">{text.floors}</legend>
                {map.floors.map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    className={option.id === floor.id ? 'on' : undefined}
                    aria-pressed={option.id === floor.id}
                    onClick={() => {
                      setFloorId(option.id)
                      setSelection(null)
                    }}
                  >
                    {option.name}
                  </button>
                ))}
              </fieldset>
            ) : null}
            {canEdit ? <EditPlanLink /> : null}
          </>
        }
      />
      <div className="office">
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
              <h2 className="office-h">
                {text.desksHere}
                <span className="e-num">
                  {interpolate(plural(taken, text.desksTaken), { total: String(desks) })}
                </span>
              </h2>
            </>
          )}
        </aside>
        <div className="office-main">
          <PlanViewport key={floor.id} label={text.planScroll}>
            <FloorPlan floor={floor} selection={selection} />
          </PlanViewport>
          <ul className="office-legend" aria-label={text.legend.label}>
            <li>
              <span className="office-key" aria-hidden="true" />
              {text.legend.free}
            </li>
            <li>
              <span className="office-key is-taken" aria-hidden="true" />
              {text.legend.taken}
            </li>
            {hasReserved ? (
              <li>
                <span className="office-key is-reserved" aria-hidden="true" />
                {text.legend.reserved}
              </li>
            ) : null}
            <li>
              <span className="office-key is-selected" aria-hidden="true" />
              {text.legend.selected}
            </li>
          </ul>
        </div>
      </div>
    </>
  )
}

export function OfficePage() {
  const session = useSession()
  const map = useResource(loadOfficeMap)
  if (map.status === 'ready')
    return <OfficeContent map={map.data} viewerId={session.person.id} canEdit={canEditPlan(session)} />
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
