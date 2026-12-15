import { ArrowCounterClockwise, FloppyDisk, MapTrifold, Plus } from '@phosphor-icons/react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router'
import type { OfficePlan } from '../../../../src/org/plan.js'
import type { PeopleList } from '../../../../src/profile/profile.js'
import { useResource } from '../../api/use-resource.js'
import { useSession } from '../../session/session-context.js'
import { PageHeader } from '../../shell/page-header.js'
import { Button, ButtonLink } from '../../ui/button.js'
import { EmptyState } from '../../ui/empty-state.js'
import { ResourceView } from '../../ui/resource-view.js'
import { loadPeople } from '../people/load.js'
import { messages } from './messages.js'
import { canEditPlan } from './plan-access.js'
import { loadOfficePlan, type SaveOutcome, saveOfficePlan } from './plan-api.js'
import { canvasLabel, type EditorSelection, PlanCanvas } from './plan-canvas.js'
import {
  addFloor,
  addIsland,
  addRoom,
  addZone,
  editorFloor,
  moveBox,
  moveFloor,
  moveIsland,
  type NewId,
  type PersonCard,
  randomId,
  removeFloor,
  removeIsland,
  removeRoom,
  removeZone,
  reshapeIsland,
  seatPerson,
  updateDesk,
  updateFloor,
  updateIsland,
  updateRoom,
  updateZone,
} from './plan-edit.js'
import { type InspectorActions, PlanInspector } from './plan-inspector.js'

const text = messages.planEditor
const historyLimit = 50

type History = { plan: OfficePlan; saved: OfficePlan; past: OfficePlan[]; lastKey: string | null }

type Notice =
  { kind: 'saved' | 'moved'; message: string } | { kind: 'failure'; outcome: SaveOutcome['status'] }

function failureText(outcome: SaveOutcome['status']): string {
  if (outcome === 'stale') return text.failures.stale
  if (outcome === 'unknown_people') return text.failures.unknownPeople
  if (outcome === 'invalid') return text.failures.invalid
  if (outcome === 'forbidden') return text.failures.forbidden
  return text.failures.failed
}

export function PlanEditor({
  initial,
  people,
  save = saveOfficePlan,
  reload,
  newId = randomId,
}: {
  initial: OfficePlan
  people: PeopleList
  save?: (plan: OfficePlan) => Promise<SaveOutcome>
  reload: () => void
  newId?: NewId
}) {
  const navigate = useNavigate()
  const [history, setHistory] = useState<History>({ plan: initial, saved: initial, past: [], lastKey: null })
  const [floorId, setFloorId] = useState(initial.floors[0]?.id)
  const [selection, setSelection] = useState<EditorSelection>({ kind: 'floor' })
  const [saving, setSaving] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const [notice, setNotice] = useState<Notice | null>(null)
  const { plan } = history
  const dirty = plan !== history.saved
  const floor = plan.floors.find((item) => item.id === floorId) ?? plan.floors[0]

  const cards = useMemo(
    () =>
      new Map<string, PersonCard>(
        people.rows.map((row) => [row.id, { id: row.id, name: row.name, teamName: row.teamName }]),
      ),
    [people],
  )

  const edit = useCallback((change: (plan: OfficePlan) => OfficePlan, key: string | null = null) => {
    setNotice(null)
    setHistory((current) => {
      const next = change(current.plan)
      if (next === current.plan) return current
      const coalesce = key !== null && key === current.lastKey
      return {
        ...current,
        plan: next,
        past: coalesce ? current.past : [...current.past.slice(-historyLimit + 1), current.plan],
        lastKey: key,
      }
    })
  }, [])

  const checkpoint = useCallback(() => {
    setHistory((current) => ({
      ...current,
      past: [...current.past.slice(-historyLimit + 1), current.plan],
      lastKey: null,
    }))
  }, [])

  const drift = useCallback((change: (plan: OfficePlan) => OfficePlan) => {
    setHistory((current) => ({ ...current, plan: change(current.plan) }))
  }, [])

  const undo = useCallback(() => {
    setNotice(null)
    setHistory((current) => {
      const previous = current.past.at(-1)
      if (!previous) return current
      return { ...current, plan: previous, past: current.past.slice(0, -1), lastKey: null }
    })
  }, [])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const field = event.target instanceof HTMLElement && event.target.closest('input, select, textarea')
      if (field) return
      if ((event.ctrlKey || event.metaKey) && !event.shiftKey && event.key.toLowerCase() === 'z') {
        event.preventDefault()
        undo()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [undo])

  useEffect(() => {
    if (!dirty) return
    const onLeave = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', onLeave)
    return () => window.removeEventListener('beforeunload', onLeave)
  }, [dirty])

  const submit = async () => {
    setSaving(true)
    setNotice(null)
    const outcome = await save(plan)
    setSaving(false)
    if (outcome.status === 'saved') {
      setHistory({ plan: outcome.plan, saved: outcome.plan, past: [], lastKey: null })
      setNotice({ kind: 'saved', message: text.saved })
    } else setNotice({ kind: 'failure', outcome: outcome.status })
  }

  const createFloor = () => {
    const result = addFloor(plan, text.newFloorName, newId)
    edit(() => result.plan)
    setFloorId(result.floorId)
    setSelection({ kind: 'floor' })
  }

  const leave = () => (dirty ? setLeaving(true) : navigate('/office'))

  const header = (
    <PageHeader
      title={text.title}
      meta={dirty ? text.unsaved : undefined}
      actions={
        <>
          <Button variant="quiet" onClick={leave}>
            {text.back}
          </Button>
          <Button onClick={undo} disabled={history.past.length === 0}>
            <ArrowCounterClockwise aria-hidden="true" />
            {text.undo}
          </Button>
          <Button variant="primary" onClick={submit} disabled={!dirty || saving}>
            <FloppyDisk aria-hidden="true" />
            {saving ? text.saving : text.save}
          </Button>
        </>
      }
    />
  )

  const banner = (
    <>
      {leaving ? (
        <div className="pe-banner" role="alert">
          <p>{text.leave.text}</p>
          <Button size="sm" variant="primary" onClick={() => navigate('/office')}>
            {text.leave.confirm}
          </Button>
          <Button size="sm" onClick={() => setLeaving(false)}>
            {text.leave.stay}
          </Button>
        </div>
      ) : null}
      <div className="pe-status" role="status">
        {notice?.kind === 'failure' ? (
          <div className="pe-banner is-failure">
            <p>{failureText(notice.outcome)}</p>
            {notice.outcome === 'stale' ? (
              <Button size="sm" onClick={reload}>
                {text.failures.reload}
              </Button>
            ) : null}
          </div>
        ) : notice ? (
          <p className="pe-banner is-ok">{notice.message}</p>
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

  const select = (next: EditorSelection) => {
    setSelection(next)
    setNotice((current) => (current?.kind === 'moved' ? null : current))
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
    removeIsland: (islandId) => {
      edit((current) => removeIsland(current, islandId))
      setSelection({ kind: 'floor' })
    },
    updateDesk: (deskId, patch) =>
      edit((current) => updateDesk(current, deskId, patch), `desk:${deskId}:${Object.keys(patch).join()}`),
    seat: (deskId, personId) => edit((current) => seatPerson(current, deskId, personId)),
    updateRoom: (roomId, patch) =>
      edit((current) => updateRoom(current, roomId, patch), `room:${roomId}:${Object.keys(patch).join()}`),
    removeRoom: (roomId) => {
      edit((current) => removeRoom(current, roomId))
      setSelection({ kind: 'floor' })
    },
    updateZone: (zoneId, patch) =>
      edit((current) => updateZone(current, zoneId, patch), `zone:${zoneId}:${Object.keys(patch).join()}`),
    removeZone: (zoneId) => {
      edit((current) => removeZone(current, zoneId))
      setSelection({ kind: 'floor' })
    },
  }

  const mapFloor = editorFloor(floor, cards, text.desk.unknownPerson)

  return (
    <>
      {header}
      {banner}
      <div className="office pe">
        <div className="office-main">
          <div className="pe-floors">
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
            <Button size="sm" variant="quiet" onClick={createFloor}>
              <Plus aria-hidden="true" />
              {text.addFloor}
            </Button>
          </div>
          <section className="office-plan" aria-label={canvasLabel(floor.name)}>
            {mapFloor ? (
              <PlanCanvas
                plan={floor}
                floor={mapFloor}
                selection={selection}
                onSelect={select}
                onBeginMove={checkpoint}
                onMove={(item) =>
                  drift((current) =>
                    item.kind === 'island'
                      ? moveIsland(current, item.id, item.x, item.y)
                      : moveBox(current, item.id, item.x, item.y),
                  )
                }
              />
            ) : null}
          </section>
        </div>
        <aside className="office-side pe-side">
          <PlanInspector
            plan={plan}
            floor={floor}
            selection={selection}
            people={cards}
            rows={people.rows}
            actions={actions}
            onMoved={(message) => setNotice({ kind: 'moved', message })}
          />
        </aside>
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
        <ResourceView resource={data} loading={text.loading} error={text.error}>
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
