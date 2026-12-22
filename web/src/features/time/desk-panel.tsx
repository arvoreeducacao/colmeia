import '../org/office.css'
import { MapTrifold } from '@phosphor-icons/react'
import { useId, useMemo, useState } from 'react'
import type { OfficeMap } from '../../../../src/org/office.js'
import { useResource } from '../../api/use-resource.js'
import { interpolate } from '../../i18n/format.js'
import { messages as shellMessages } from '../../shell/messages.js'
import { useOpensInPeopleOps } from '../../shell/nav-context.js'
import { Button, ButtonLink } from '../../ui/button.js'
import { ChoiceGroup } from '../../ui/choice-group.js'
import { EmptyState } from '../../ui/empty-state.js'
import { ResourceView } from '../../ui/resource-view.js'
import { DeskCard, MyDeskToast } from '../org/desk-card.js'
import { type DeskPicking, FloorPlan } from '../org/floor-plan.js'
import { loadOfficeMap } from '../org/load-office-map.js'
import { messages as orgMessages } from '../org/messages.js'
import { myDeskPlace, type OfficeViewer } from '../org/my-desk.js'
import { PlanViewport } from '../org/plan-viewport.js'
import { type MyDeskDeps, useMyDesk, useOfficeViewer } from '../org/use-my-desk.js'
import { messages } from './messages.js'

const t = messages.desk
const orgText = orgMessages.office

function OfficeLink({ size }: { size?: 'sm' }) {
  const away = useOpensInPeopleOps('/office')
  return (
    <ButtonLink
      size={size}
      to="/office"
      aria-label={away ? `${shellMessages.seeInPeopleOps}: ${shellMessages.nav.slots.office}` : undefined}
    >
      {away ? shellMessages.seeInPeopleOps : t.openOffice}
    </ButtonLink>
  )
}

export function DeskView({ map, viewer, deps }: { map: OfficeMap; viewer: OfficeViewer; deps?: MyDeskDeps }) {
  const titleId = useId()
  const desk = useMyDesk(map, viewer, deps)
  const mine = myDeskPlace(desk.map, viewer.person.id)
  const [floorId, setFloorId] = useState(
    () => myDeskPlace(map, viewer.person.id)?.floor.id ?? map.floors[0]?.id,
  )
  const [selected, setSelected] = useState<string | null>(null)
  const picking = useMemo<DeskPicking>(
    () => ({ viewerId: viewer.person.id, onPick: setSelected }),
    [viewer.person.id],
  )
  const floor = desk.map.floors.find((candidate) => candidate.id === floorId) ?? desk.map.floors[0]

  if (!floor) {
    return (
      <section className="tc-desk" aria-label={t.noPlan.title}>
        <EmptyState icon={MapTrifold} title={t.noPlan.title} text={t.noPlan.text} action={<OfficeLink />} />
      </section>
    )
  }

  const selectedId =
    selected && floor.islands.some((island) => island.desks.some((item) => item.id === selected))
      ? selected
      : null
  const busy = desk.pending !== null
  return (
    <section className="tc-desk" aria-labelledby={titleId}>
      <header className="tc-desk-head">
        <h2 className="tc-desk-title" id={titleId}>
          {mine ? interpolate(t.floorToday, { floor: mine.floor.name }) : t.noDesk}
        </h2>
        <span className="e-muted">
          {mine
            ? interpolate(t.yourDesk, { label: mine.desk.label })
            : viewer.present
              ? t.noDeskText
              : orgText.myDesk.notPresent}
        </span>
        {desk.map.floors.length > 1 ? (
          <ChoiceGroup
            label={orgText.floors}
            className="tc-desk-floors"
            choices={desk.map.floors.map((option) => ({ id: option.id, label: option.name }))}
            value={floor.id}
            onChange={(id) => {
              setFloorId(id)
              setSelected(null)
            }}
          />
        ) : null}
      </header>
      <PlanViewport
        key={floor.id}
        label={orgText.planPick}
        fill
        pannable
        overlay={
          selectedId ? (
            <DeskCard
              key={selectedId}
              deskId={selectedId}
              viewer={viewer}
              desk={desk}
              onClose={() => setSelected(null)}
            />
          ) : null
        }
      >
        <FloorPlan
          floor={floor}
          selection={selectedId ? { kind: 'desk', id: selectedId } : null}
          picking={picking}
        />
      </PlanViewport>
      <div className="tc-desk-foot">
        {mine && viewer.present ? (
          <Button
            size="sm"
            variant="quiet"
            aria-disabled={busy}
            aria-busy={busy}
            onClick={() => {
              if (!busy) desk.choose(null)
            }}
          >
            {busy ? orgText.myDesk.saving : orgText.myDesk.leave}
          </Button>
        ) : null}
        <OfficeLink size="sm" />
      </div>
      <MyDeskToast desk={desk} />
    </section>
  )
}

export function DeskPanel() {
  const viewer = useOfficeViewer()
  const map = useResource(loadOfficeMap)
  return (
    <ResourceView
      resource={map}
      loading={messages.loading}
      shape="plan"
      error={{ ...messages.failure, title: t.loadError }}
    >
      {(data) => <DeskView map={data} viewer={viewer} />}
    </ResourceView>
  )
}
