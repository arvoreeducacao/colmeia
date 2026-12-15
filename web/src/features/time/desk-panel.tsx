import '../org/office.css'
import { MapTrifold } from '@phosphor-icons/react'
import type { OfficeMap } from '../../../../src/org/office.js'
import { useResource } from '../../api/use-resource.js'
import { interpolate } from '../../i18n/format.js'
import { ButtonLink } from '../../ui/button.js'
import { EmptyState } from '../../ui/empty-state.js'
import { ResourceView } from '../../ui/resource-view.js'
import { FloorPlan } from '../org/floor-plan.js'
import { loadOfficeMap } from '../org/load-office-map.js'
import { messages as orgMessages } from '../org/messages.js'
import { findSeat } from '../org/office-search.js'
import { messages } from './messages.js'

const t = messages.desk
const orgText = orgMessages.office

export function DeskView({ map, personId }: { map: OfficeMap; personId: string }) {
  const seat = findSeat(map, personId)
  if (!seat) {
    return (
      <section className="tc-desk" aria-label={t.noDesk}>
        <EmptyState
          icon={MapTrifold}
          title={t.noDesk}
          text={t.noDeskText}
          action={<ButtonLink to="/office">{t.openOffice}</ButtonLink>}
        />
      </section>
    )
  }
  return (
    <section className="tc-desk" aria-labelledby="tc-desk-title">
      <header className="tc-desk-head">
        <h2 className="tc-desk-title" id="tc-desk-title">
          {interpolate(t.floorToday, { floor: seat.floor.name })}
        </h2>
        <span className="e-muted">{interpolate(t.yourDesk, { label: seat.desk.label })}</span>
      </header>
      <section className="tc-desk-plan" aria-label={orgText.planScroll}>
        <FloorPlan floor={seat.floor} selection={{ kind: 'desk', id: seat.desk.id }} />
      </section>
    </section>
  )
}

export function DeskPanel({ personId }: { personId: string }) {
  const map = useResource(loadOfficeMap)
  return (
    <ResourceView
      resource={map}
      loading={messages.loading}
      shape="plan"
      error={{ ...messages.failure, title: t.loadError }}
    >
      {(data) => <DeskView map={data} personId={personId} />}
    </ResourceView>
  )
}
