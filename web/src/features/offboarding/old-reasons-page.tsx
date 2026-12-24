import { Stack } from '@phosphor-icons/react'
import { useState } from 'react'
import type { MergePair, OldReasons } from '../../../../src/offboarding/old-reasons-model.js'
import { interpolate, plural } from '../../i18n/format.js'
import { Button } from '../../ui/button.js'
import { EmptyState } from '../../ui/empty-state.js'
import { ModelHead } from '../../ui/model-head.js'
import { ResourceView } from '../../ui/resource-view.js'
import { Select } from '../../ui/select.js'
import { useReloadable } from '../time/use-reloadable.js'
import { loadOldReasons, mergeOldReasons, undoOldReason } from './api.js'
import { messages } from './messages.js'
import { Crumb } from './offboarding-page.js'

const t = messages.reasons.old
type Pending = OldReasons['pending'][number]
type Merged = OldReasons['merged'][number]

export type OldReasonActions = {
  merge: (pairs: readonly MergePair[]) => void
  undo: (key: string) => void
}

const dayOf = (iso: string) =>
  new Date(iso).toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    timeZone: 'America/Sao_Paulo',
  })

function PendingRow({
  item,
  options,
  chosen,
  busy,
  onChoose,
  onMerge,
}: {
  item: Pending
  options: OldReasons['options']
  chosen: string | null
  busy: boolean
  onChoose: (reasonId: string) => void
  onMerge: (reasonId: string) => void
}) {
  return (
    <li className="of-old-reason">
      <span className="of-reason-name">
        {item.name}
        <small>{t.sides[item.decidedBy]}</small>
      </span>
      <Select
        size="sm"
        label={t.into}
        placeholder={t.pick}
        value={chosen}
        options={options
          .filter((reason) => reason.decidedBy === item.decidedBy)
          .map((reason) => ({ value: reason.id, label: reason.name }))}
        onChange={onChoose}
      />
      <Button
        size="sm"
        disabled={chosen === null || busy}
        aria-label={interpolate(t.mergeNamed, { name: item.name })}
        onClick={() => chosen && onMerge(chosen)}
      >
        {t.merge}
      </Button>
    </li>
  )
}

function MergedRow({ item, busy, onUndo }: { item: Merged; busy: boolean; onUndo: () => void }) {
  const values = { name: item.reasonName, by: item.byName ?? '', date: dayOf(item.at) }
  return (
    <li className="of-old-reason is-merged">
      <span className="of-reason-name">
        {item.name}
        <small>{interpolate(item.byName ? t.countsBy : t.counts, values)}</small>
      </span>
      <Button
        size="sm"
        variant="tertiary"
        disabled={busy}
        aria-label={interpolate(t.undoNamed, { name: item.name })}
        onClick={onUndo}
      >
        {t.undo}
      </Button>
    </li>
  )
}

export function OldReasonsView({
  data,
  busy = false,
  failed = false,
  actions,
}: {
  data: OldReasons
  busy?: boolean
  failed?: boolean
  actions: OldReasonActions
}) {
  const [choices, setChoices] = useState<Record<string, string>>({})
  const chosenOf = (item: Pending) => choices[item.key] ?? item.suggestedId
  const suggested = data.pending.filter((item) => item.suggestedId !== null)
  const pairs = suggested.flatMap((item) => {
    const reasonId = chosenOf(item)
    return reasonId ? [{ key: item.key, reasonId }] : []
  })
  const groups = [
    { id: 'suggested', items: suggested },
    { id: 'unsure', items: data.pending.filter((item) => item.suggestedId === null) },
  ] as const
  return (
    <div className="e-model">
      <ModelHead
        title={t.title}
        summary={t.summary}
        actions={
          pairs.length > 0 ? (
            <Button
              variant="primary"
              disabled={busy}
              aria-busy={busy || undefined}
              onClick={() => actions.merge(pairs)}
            >
              {busy ? t.busy : plural(pairs.length, t.all)}
            </Button>
          ) : undefined
        }
      />
      {failed ? (
        <p className="e-field-error" role="alert">
          {t.failed}
        </p>
      ) : null}
      {data.pending.length === 0 && data.merged.length === 0 ? (
        <EmptyState icon={Stack} title={t.empty.title} text={t.empty.text} />
      ) : null}
      {groups.map(({ id, items }) =>
        items.length > 0 ? (
          <section key={id} aria-labelledby={`of-old-${id}`}>
            <h3 className="of-reasons-title" id={`of-old-${id}`}>
              {t[id]}
            </h3>
            <ul className="of-reasons">
              {items.map((item) => (
                <PendingRow
                  key={item.key}
                  item={item}
                  options={data.options}
                  chosen={chosenOf(item)}
                  busy={busy}
                  onChoose={(reasonId) => setChoices((current) => ({ ...current, [item.key]: reasonId }))}
                  onMerge={(reasonId) => actions.merge([{ key: item.key, reasonId }])}
                />
              ))}
            </ul>
          </section>
        ) : null,
      )}
      {data.merged.length > 0 ? (
        <section aria-labelledby="of-old-merged">
          <h3 className="of-reasons-title" id="of-old-merged">
            {t.merged}
          </h3>
          <ul className="of-reasons">
            {data.merged.map((item) => (
              <MergedRow key={item.key} item={item} busy={busy} onUndo={() => actions.undo(item.key)} />
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  )
}

export function OldReasonsPage() {
  const { resource } = useReloadable(() => loadOldReasons)
  const [changed, setChanged] = useState<OldReasons | null>(null)
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle')
  const run = async (change: () => Promise<OldReasons>) => {
    if (state === 'busy') return
    setState('busy')
    try {
      setChanged(await change())
      setState('idle')
    } catch {
      setState('failed')
    }
  }
  return (
    <>
      <Crumb name={messages.reasons.title} inside={{ to: '/offboardings/settings', label: t.title }} />
      <div className="e-body">
        <ResourceView resource={resource} loading={t.loading} shape="groups" heading error={t.failure}>
          {(data) => (
            <OldReasonsView
              data={changed ?? data}
              busy={state === 'busy'}
              failed={state === 'failed'}
              actions={{
                merge: (pairs) => void run(() => mergeOldReasons(pairs)),
                undo: (key) => void run(() => undoOldReason(key)),
              }}
            />
          )}
        </ResourceView>
      </div>
    </>
  )
}
