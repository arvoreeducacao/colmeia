import {
  ArrowClockwise,
  ArrowCounterClockwise,
  CheckCircle,
  CloudArrowUp,
  Eye,
  MapTrifold,
  PencilSimple,
  Plus,
  WarningCircle,
} from '@phosphor-icons/react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import type { OfficePlan } from '../../../../src/org/plan.js'
import type { PeopleList } from '../../../../src/profile/profile.js'
import { useResource } from '../../api/use-resource.js'
import { interpolate } from '../../i18n/format.js'
import { useSession } from '../../session/session-context.js'
import { PageHeader } from '../../shell/page-header.js'
import { Button, ButtonLink } from '../../ui/button.js'
import { EmptyState } from '../../ui/empty-state.js'
import { ResourceView } from '../../ui/resource-view.js'
import { loadPeople } from '../people/load.js'
import { messages } from './messages.js'
import { canEditPlan } from './plan-access.js'
import { loadOfficePlan, type SaveOutcome, saveOfficePlan } from './plan-api.js'
import { type Autosaver, createAutosaver, type SaveFailure, type SaveState } from './plan-autosave.js'
import { type CanvasActions, canvasLabel, type EditorSelection, PlanCanvas } from './plan-canvas.js'
import { PlanViewport } from './plan-viewport.js'
import {
  addDeskAt,
  addFloor,
  addIsland,
  addRoom,
  addZone,
  duplicateIsland,
  editorFloor,
  findDesk,
  growIsland,
  moveBox,
  moveFloor,
  moveIsland,
  type NewId,
  neighborDesk,
  type PersonCard,
  randomId,
  removeDesk,
  removeFloor,
  removeIsland,
  removeRoom,
  removeZone,
  reshapeIsland,
  seatPerson,
  swapDesks,
  updateDesk,
  updateFloor,
  updateIsland,
  updateRoom,
  updateZone,
} from './plan-edit.js'
import {
  absorbSeats,
  checkpoint,
  drift,
  type PlanHistory,
  record,
  redo,
  startHistory,
  undo,
} from './plan-history.js'
import { type InspectorActions, PlanInspector } from './plan-inspector.js'
import { PeoplePanel } from './plan-people.js'

const text = messages.planEditor

type Notice = { message: string; undoable: boolean }
type SideTab = 'details' | 'people'

function loadLatestPlan(): Promise<OfficePlan> {
  return loadOfficePlan(new AbortController().signal)
}

function failureText(failure: SaveFailure): string {
  if (failure === 'stale') return text.failures.stale
  if (failure === 'unknown_people') return text.failures.unknownPeople
  if (failure === 'invalid') return text.failures.invalid
  if (failure === 'forbidden') return text.failures.forbidden
  return text.failures.failed
}

function SaveIndicator({ state, onRetry }: { state: SaveState; onRetry: () => void }) {
  if (state.status === 'failed') {
    return (
      <span className="pln-save is-failed">
        <WarningCircle aria-hidden="true" />
        {text.autosave.failed}
        {state.failure === 'stale' || state.failure === 'forbidden' ? null : (
          <Button size="sm" variant="quiet" onClick={onRetry}>
            {text.autosave.retry}
          </Button>
        )}
      </span>
    )
  }
  const Icon = state.status === 'saved' ? CheckCircle : CloudArrowUp
  return (
    <span className={`pln-save is-${state.status}`}>
      <Icon aria-hidden="true" />
      {text.autosave[state.status]}
    </span>
  )
}

export function PlanEditor({
  initial,
  people,
  save = saveOfficePlan,
  load = loadLatestPlan,
  reload,
  newId = randomId,
}: {
  initial: OfficePlan
  people: PeopleList
  save?: (plan: OfficePlan) => Promise<SaveOutcome>
  load?: () => Promise<OfficePlan>
  reload: () => void
  newId?: NewId
}) {
  const navigate = useNavigate()
  const [history, setHistory] = useState<PlanHistory>(() => startHistory(initial))
  const [floorId, setFloorId] = useState(initial.floors[0]?.id)
  const [selection, setSelection] = useState<EditorSelection>({ kind: 'floor' })
  const [saveState, setSaveState] = useState<SaveState>({ status: 'saved' })
  const [leaving, setLeaving] = useState(false)
  const [notice, setNotice] = useState<Notice | null>(null)
  const [preview, setPreview] = useState(false)
  const [tab, setTab] = useState<SideTab>('details')
  const { plan } = history
  const floor = plan.floors.find((item) => item.id === floorId) ?? plan.floors[0]

  const stateRef = useRef(saveState)
  stateRef.current = saveState
  const saver = useRef<Autosaver | null>(null)
  if (!saver.current) {
    saver.current = createAutosaver({
      revision: initial.revision,
      save,
      onState: setSaveState,
      absorb: {
        base: initial,
        load,
        onAbsorb: (seats) => {
          setHistory((current) => absorbSeats(current, seats))
          if (seats.length > 0) setNotice({ message: text.notices.absorbed, undoable: false })
        },
      },
    })
  }
  const scheduled = useRef(initial)

  useEffect(() => {
    if (plan === scheduled.current) return
    scheduled.current = plan
    saver.current?.schedule(plan)
  }, [plan])

  useEffect(() => () => saver.current?.dispose(), [])

  const cards = useMemo(
    () =>
      new Map<string, PersonCard>(
        people.rows.map((row) => [row.id, { id: row.id, name: row.name, teamName: row.teamName }]),
      ),
    [people],
  )

  const edit = useCallback((change: (plan: OfficePlan) => OfficePlan, key: string | null = null) => {
    setNotice(null)
    setHistory((current) => record(current, change(current.plan), key))
  }, [])

  const tell = (message: string, undoable = false) => setNotice({ message, undoable })

  const stepBack = useCallback(() => {
    setNotice(null)
    setHistory(undo)
  }, [])

  const stepForward = useCallback(() => {
    setNotice(null)
    setHistory(redo)
  }, [])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const field = event.target instanceof HTMLElement && event.target.closest('input, select, textarea')
      if (field || !(event.ctrlKey || event.metaKey)) return
      const key = event.key.toLowerCase()
      if (key === 'z' && !event.shiftKey) {
        event.preventDefault()
        stepBack()
      } else if ((key === 'z' && event.shiftKey) || key === 'y') {
        event.preventDefault()
        stepForward()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [stepBack, stepForward])

  useEffect(() => {
    if (saveState.status === 'saved') return
    const onLeave = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', onLeave)
    return () => window.removeEventListener('beforeunload', onLeave)
  }, [saveState.status])

  const createFloor = () => {
    const result = addFloor(plan, text.newFloorName, newId)
    edit(() => result.plan)
    setFloorId(result.floorId)
    setSelection({ kind: 'floor' })
  }

  const leave = async () => {
    await saver.current?.flush()
    if (stateRef.current.status === 'saved') navigate('/office')
    else setLeaving(true)
  }

  const header = (
    <PageHeader
      title={text.title}
      meta={<SaveIndicator state={saveState} onRetry={() => saver.current?.retry()} />}
      actions={
        <>
          <Button variant="quiet" onClick={leave}>
            {text.back}
          </Button>
          <Button onClick={stepBack} disabled={history.past.length === 0} title={`${text.undo} (Ctrl+Z)`}>
            <ArrowCounterClockwise aria-hidden="true" />
            <span className="pln-label">{text.undo}</span>
          </Button>
          <Button
            onClick={stepForward}
            disabled={history.future.length === 0}
            title={`${text.redo} (Ctrl+Shift+Z)`}
          >
            <ArrowClockwise aria-hidden="true" />
            <span className="pln-label">{text.redo}</span>
          </Button>
          <Button
            variant={preview ? 'primary' : 'default'}
            aria-pressed={preview}
            onClick={() => setPreview(!preview)}
          >
            {preview ? <PencilSimple aria-hidden="true" /> : <Eye aria-hidden="true" />}
            <span className="pln-label">{preview ? text.edit : text.preview}</span>
          </Button>
        </>
      }
    />
  )

  const banner = (
    <>
      {leaving ? (
        <div className="pln-banner" role="alert">
          <p>{text.leave.text}</p>
          <Button size="sm" variant="primary" onClick={() => navigate('/office')}>
            {text.leave.confirm}
          </Button>
          <Button size="sm" onClick={() => setLeaving(false)}>
            {text.leave.stay}
          </Button>
        </div>
      ) : null}
      <div className="pln-status" role="status">
        {saveState.status === 'failed' ? (
          <div className="pln-banner is-failure">
            <p>{failureText(saveState.failure)}</p>
            {saveState.failure === 'stale' ? (
              <Button size="sm" onClick={reload}>
                {text.failures.reload}
              </Button>
            ) : null}
          </div>
        ) : notice ? (
          <div className="pln-banner is-ok">
            <p>{notice.message}</p>
            {notice.undoable ? (
              <Button size="sm" variant="quiet" onClick={stepBack}>
                {text.notices.undo}
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>
    </>
  )

  if (!floor) {
    return (
      <>
        {header}
        {banner}
        <div className="e-body">
          <EmptyState
            icon={MapTrifold}
            title={text.noFloors.title}
            text={text.noFloors.text}
            action={
              <Button variant="primary" onClick={createFloor}>
                <Plus aria-hidden="true" />
                {text.addFloor}
              </Button>
            }
          />
        </div>
      </>
    )
  }

  const select = (next: EditorSelection) => setSelection(next)

  const seat = (deskId: string, personId: string | null) => {
    edit((current) => seatPerson(current, deskId, personId))
    const desk = findDesk(plan, deskId)?.desk
    const person = personId ? cards.get(personId) : null
    if (desk && person) tell(interpolate(text.notices.seated, { name: person.name, label: desk.label }), true)
    if (desk && !personId) tell(text.notices.released, true)
  }

  const remove = (target: EditorSelection) => {
    if (target.kind === 'island') {
      edit((current) => removeIsland(current, target.id))
      setSelection({ kind: 'floor' })
      tell(text.notices.removedIsland, true)
    } else if (target.kind === 'desk') {
      const island = floor.islands.find((item) => item.desks.some((desk) => desk.id === target.id))
      edit((current) => removeDesk(current, target.id))
      setSelection(island ? { kind: 'island', id: island.id } : { kind: 'floor' })
      tell(text.notices.removedDesk, true)
    } else if (target.kind === 'zone' || target.kind === 'room') {
      edit((current) =>
        target.kind === 'zone' ? removeZone(current, target.id) : removeRoom(current, target.id),
      )
      setSelection({ kind: 'floor' })
      tell(text.notices.removedArea, true)
    }
  }

  const canvasActions: CanvasActions = {
    select,
    beginMove: () => setHistory(checkpoint),
    move: (item) =>
      setHistory((current) =>
        drift(
          current,
          item.kind === 'island'
            ? moveIsland(current.plan, item.id, item.x, item.y)
            : moveBox(current.plan, item.id, item.x, item.y),
        ),
      ),
    swapDesks: (fromId, toId) => {
      edit((current) => swapDesks(current, fromId, toId))
      tell(text.notices.swapped, true)
    },
    shiftDesk: (deskId, direction) => {
      const island = floor.islands.find((item) => item.desks.some((desk) => desk.id === deskId))
      const next = island ? neighborDesk(island, deskId, direction) : undefined
      if (!next) return
      edit((current) => swapDesks(current, deskId, next.id))
      setSelection({ kind: 'desk', id: next.id })
    },
    assign: (deskId, personId) => seat(deskId, personId),
    addDesk: (islandId, cell) => {
      const result = addDeskAt(plan, islandId, cell, newId)
      if (!result.deskId) return
      edit(() => result.plan)
      setSelection({ kind: 'desk', id: result.deskId })
    },
    release: (deskId) => seat(deskId, null),
    remove,
    duplicate: (islandId) => {
      const result = duplicateIsland(plan, islandId, newId)
      if (!result.islandId) return
      edit(() => result.plan)
      setSelection({ kind: 'island', id: result.islandId })
      tell(text.notices.duplicated, true)
    },
    grow: (islandId, axis) => {
      const next = growIsland(plan, islandId, axis, newId)
      edit(() => next)
    },
    rename: (item, value) => {
      if (item.kind === 'island') edit((current) => updateIsland(current, item.id, { label: value }))
      else if (item.kind === 'zone') edit((current) => updateZone(current, item.id, { label: value || null }))
      else if (value) edit((current) => updateRoom(current, item.id, { name: value }))
    },
  }

  const actions: InspectorActions = {
    select,
    renameFloor: (name) =>
      edit((current) => updateFloor(current, floor.id, { name }), `floor-name:${floor.id}`),
    resizeFloor: (size) => edit((current) => updateFloor(current, floor.id, size), `floor-size:${floor.id}`),
    moveFloor: (step) => edit((current) => moveFloor(current, floor.id, step)),
    removeFloor: () => {
      edit((current) => removeFloor(current, floor.id))
      setFloorId(undefined)
      setSelection({ kind: 'floor' })
    },
    addIsland: (shape) => {
      const result = addIsland(plan, floor.id, shape, newId)
      edit(() => result.plan)
      setSelection({ kind: 'island', id: result.islandId })
    },
    addRoom: () => {
      const result = addRoom(plan, floor.id, text.add.newRoom, newId)
      edit(() => result.plan)
      setSelection({ kind: 'room', id: result.roomId })
    },
    addZone: (kind) => {
      const result = addZone(plan, floor.id, kind, newId)
      edit(() => result.plan)
      setSelection({ kind: 'zone', id: result.zoneId })
    },
    renameIsland: (islandId, label) =>
      edit((current) => updateIsland(current, islandId, { label }), `island-name:${islandId}`),
    reshapeIsland: (islandId, shape) => {
      const next = reshapeIsland(plan, islandId, shape, newId)
      edit(() => next)
    },
    moveItem: (kind, id, x, y) =>
      edit(
        (current) => (kind === 'island' ? moveIsland(current, id, x, y) : moveBox(current, id, x, y)),
        `move:${id}`,
      ),
    removeIsland: (islandId) => remove({ kind: 'island', id: islandId }),
    updateDesk: (deskId, patch) =>
      edit((current) => updateDesk(current, deskId, patch), `desk:${deskId}:${Object.keys(patch).join()}`),
    seat,
    updateRoom: (roomId, patch) =>
      edit((current) => updateRoom(current, roomId, patch), `room:${roomId}:${Object.keys(patch).join()}`),
    removeRoom: (roomId) => remove({ kind: 'room', id: roomId }),
    updateZone: (zoneId, patch) =>
      edit((current) => updateZone(current, zoneId, patch), `zone:${zoneId}:${Object.keys(patch).join()}`),
    removeZone: (zoneId) => remove({ kind: 'zone', id: zoneId }),
  }

  const mapFloor = editorFloor(floor, cards, text.desk.unknownPerson)
  const selectedDesk = selection.kind === 'desk' ? findDesk(plan, selection.id) : undefined

  return (
    <>
      {header}
      {banner}
      <div className={preview ? 'office plan-editor is-preview' : 'office plan-editor'}>
        <div className="office-main">
          <div className="pln-floors">
            <fieldset className="e-seg">
              <legend className="e-visually-hidden">{text.floors}</legend>
              {plan.floors.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  className={option.id === floor.id ? 'on' : undefined}
                  aria-pressed={option.id === floor.id}
                  onClick={() => {
                    setFloorId(option.id)
                    setSelection({ kind: 'floor' })
                  }}
                >
                  {option.name}
                </button>
              ))}
            </fieldset>
            {preview ? (
              <p className="pln-hint">{text.previewHint}</p>
            ) : (
              <Button size="sm" variant="quiet" onClick={createFloor}>
                <Plus aria-hidden="true" />
                {text.addFloor}
              </Button>
            )}
          </div>
          <PlanViewport key={floor.id} label={canvasLabel(floor.name)}>
            {mapFloor ? (
              <PlanCanvas
                plan={floor}
                floor={mapFloor}
                selection={selection}
                preview={preview}
                actions={canvasActions}
              />
            ) : null}
          </PlanViewport>
        </div>
        {preview ? null : (
          <aside className="office-side pln-side">
            <fieldset className="e-seg pln-tabs">
              <legend className="e-visually-hidden">{text.sidebar.details}</legend>
              {(['details', 'people'] as const).map((option) => (
                <button
                  key={option}
                  type="button"
                  className={tab === option ? 'on' : undefined}
                  aria-pressed={tab === option}
                  onClick={() => setTab(option)}
                >
                  {text.sidebar[option]}
                </button>
              ))}
            </fieldset>
            {tab === 'people' ? (
              <PeoplePanel
                plan={plan}
                rows={people.rows}
                deskLabel={selectedDesk ? selectedDesk.desk.label : null}
                onAssign={(personId) => {
                  if (selectedDesk) seat(selectedDesk.desk.id, personId)
                }}
                onLocate={(place) => {
                  setFloorId(place.floor.id)
                  setSelection({ kind: 'desk', id: place.desk.id })
                }}
              />
            ) : (
              <PlanInspector
                plan={plan}
                floor={floor}
                selection={selection}
                people={cards}
                rows={people.rows}
                actions={actions}
                onMoved={(message) => tell(message, true)}
              />
            )}
          </aside>
        )}
      </div>
    </>
  )
}

const loadEditorData = async (signal: AbortSignal) => {
  const [plan, people] = await Promise.all([loadOfficePlan(signal), loadPeople(signal)])
  return { plan, people }
}

function PlanEditorLoader({ reload }: { reload: () => void }) {
  const data = useResource(loadEditorData)
  if (data.status === 'ready') {
    return <PlanEditor initial={data.data.plan} people={data.data.people} reload={reload} />
  }
  return (
    <>
      <PageHeader title={text.title} />
      <div className="e-body">
        <ResourceView resource={data} loading={text.loading} shape="plan" error={text.error}>
          {() => null}
        </ResourceView>
      </div>
    </>
  )
}

export function PlanEditorPage() {
  const session = useSession()
  const [attempt, setAttempt] = useState(0)
  if (!canEditPlan(session)) {
    return (
      <>
        <PageHeader title={text.title} />
        <div className="e-body">
          <EmptyState
            icon={MapTrifold}
            title={text.noAccess.title}
            text={text.noAccess.text}
            action={<ButtonLink to="/office">{text.back}</ButtonLink>}
          />
        </div>
      </>
    )
  }
  return <PlanEditorLoader key={attempt} reload={() => setAttempt((value) => value + 1)} />
}
