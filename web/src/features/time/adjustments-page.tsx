import { Checks } from '@phosphor-icons/react'
import { useState } from 'react'
import { interpolate, plural } from '../../i18n/format.js'
import { messages as shellMessages } from '../../shell/messages.js'
import { PageHeader } from '../../shell/page-header.js'
import { Button } from '../../ui/button.js'
import { EmptyState } from '../../ui/empty-state.js'
import { ModelHead } from '../../ui/model-head.js'
import { ResourceView } from '../../ui/resource-view.js'
import { decideAdjustment, loadPending, type PendingAdjustment } from './clock-api.js'
import { clockText } from './clock-messages.js'
import { longDate } from './format.js'
import { useReloadable } from './use-reloadable.js'

const t = clockText.adjustments

export function adjustmentDetail(item: Pick<PendingAdjustment, 'date' | 'kind' | 'time'>): string {
  const day = longDate(item.date)
  if (item.kind === 'excused_day' || !item.time) return interpolate(t.excused, { day })
  return interpolate(t.missing, { day, label: clockText.mirror.adjustments.punch, time: item.time })
}

export function PendingItem({
  item,
  onDecided,
}: {
  item: PendingAdjustment
  onDecided: (id: string) => void
}) {
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle')
  const decide = async (approve: boolean) => {
    setState('busy')
    try {
      await decideAdjustment(item.id, approve)
      onDecided(item.id)
    } catch {
      setState('failed')
    }
  }
  return (
    <li className="ck-pending">
      <div className="ck-pending-text">
        <p className="ck-eyebrow">{t.eyebrow}</p>
        <p className="ck-pending-title">{interpolate(t.item, { name: item.personName })}</p>
        <p className="ck-pending-detail">{adjustmentDetail(item)}</p>
        <p className="ck-muted">“{item.reason}”</p>
        <p className="ck-muted e-num">
          {item.dayPunches.length
            ? interpolate(t.dayPunches, { times: item.dayPunches.join(' · ') })
            : t.noDayPunches}
        </p>
        {state === 'failed' ? (
          <p className="e-field-error" role="alert">
            {t.failed}
          </p>
        ) : null}
      </div>
      <div className="ck-pending-actions">
        <Button variant="tertiary" disabled={state === 'busy'} onClick={() => void decide(false)}>
          {t.decline}
        </Button>
        <Button disabled={state === 'busy'} onClick={() => void decide(true)}>
          {t.approve}
        </Button>
      </div>
    </li>
  )
}

export function PendingList({ items, onChanged }: { items: PendingAdjustment[]; onChanged: () => void }) {
  const [gone, setGone] = useState<Set<string>>(() => new Set())
  const shown = items.filter((item) => !gone.has(item.id))
  return (
    <div className="ck-adjustments">
      <ModelHead
        eyebrow={shellMessages.nav.bundles.time}
        title={t.title}
        summary={plural(shown.length, t.lead)}
      />
      {shown.length === 0 ? (
        <div className="ck-empty">
          <EmptyState icon={Checks} title={t.empty.title} text={t.empty.text} />
        </div>
      ) : (
        <ul className="ck-pending-list">
          {shown.map((item) => (
            <PendingItem
              key={item.id}
              item={item}
              onDecided={(id) => {
                setGone((current) => new Set(current).add(id))
                onChanged()
              }}
            />
          ))}
        </ul>
      )}
    </div>
  )
}

export function AdjustmentsPage() {
  const { resource, reload } = useReloadable(() => loadPending)
  return (
    <>
      <PageHeader title={t.title} />
      <div className="e-body">
        <ResourceView
          resource={resource}
          loading={clockText.loading}
          shape="rows"
          rows={3}
          heading
          error={{ ...clockText.failure, title: t.loadError }}
        >
          {(data) => <PendingList items={data.items} onChanged={reload} />}
        </ResourceView>
      </div>
    </>
  )
}
