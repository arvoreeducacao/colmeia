import { WarningCircle } from '@phosphor-icons/react'
import { useCallback, useId, useState } from 'react'
import { AllSaved } from '../../ui/all-saved.js'
import { Button } from '../../ui/button.js'
import { RadioGroup } from '../../ui/radio-group.js'
import { Select } from '../../ui/select.js'
import type { ApprovalDelivery, ApprovalDeliveryMode, ApprovalDeliveryView } from './api/schemas.js'
import { messages } from './messages.js'
import { useRecruiting } from './recruiting-context.js'
import { useLoader } from './use-loader.js'

const text = messages.settings.approval

const sameDelivery = (a: ApprovalDelivery, b: ApprovalDelivery) =>
  a.mode === b.mode && (a.mode === 'direct' || a.channel?.id === b.channel?.id)

export function ApprovalDeliveryForm({
  view,
  onSave,
}: {
  view: ApprovalDeliveryView
  onSave: (delivery: ApprovalDelivery) => Promise<ApprovalDelivery>
}) {
  const [saved, setSaved] = useState(view.delivery)
  const [draft, setDraft] = useState(view.delivery)
  const [state, setState] = useState<'idle' | 'busy' | 'failed' | 'missing'>('idle')
  const channels = view.channels ?? []
  const options = [...channels]
  if (draft.channel && !options.some((channel) => channel.id === draft.channel?.id))
    options.unshift(draft.channel)
  const dirty = !sameDelivery(draft, saved)
  const busy = state === 'busy'
  const needsChannel = draft.mode !== 'direct'

  const save = async () => {
    if (needsChannel && !draft.channel) {
      setState('missing')
      return
    }
    setState('busy')
    try {
      const next = await onSave(draft)
      setSaved(next)
      setDraft(next)
      setState('idle')
    } catch {
      setState('failed')
    }
  }

  return (
    <div className="rc-approval-delivery">
      {view.slack ? null : <p className="rc-approval-note">{text.noSlack}</p>}
      <RadioGroup<ApprovalDeliveryMode>
        label={text.where}
        options={(['direct', 'channel', 'both'] as const).map((mode) => ({
          value: mode,
          label: text.modes[mode],
        }))}
        value={draft.mode}
        disabled={busy}
        onChange={(mode) => {
          setDraft((prev) => ({ ...prev, mode }))
          setState('idle')
        }}
      />
      {needsChannel ? (
        <div className="rc-approval-channel">
          <Select
            label={text.channel}
            placeholder={text.pick}
            options={options.map((channel) => ({ value: channel.id, label: `#${channel.name}` }))}
            value={draft.channel?.id ?? null}
            disabled={busy || options.length === 0}
            error={state === 'missing' ? text.channelRequired : undefined}
            hint={options.length === 0 ? text.noChannels : text.missing}
            onChange={(id) => {
              const channel = options.find((item) => item.id === id) ?? null
              setDraft((prev) => ({ ...prev, channel }))
              setState('idle')
            }}
          />
          <p className="rc-approval-note">{text.channelHint}</p>
        </div>
      ) : null}
      <div className="rc-approval-actions">
        {state === 'failed' ? (
          <p className="rc-error" role="alert">
            <WarningCircle aria-hidden="true" />
            {text.failed}
          </p>
        ) : null}
        {dirty || busy ? (
          <>
            <Button
              disabled={busy}
              onClick={() => {
                setDraft(saved)
                setState('idle')
              }}
            >
              {text.discard}
            </Button>
            <Button variant="primary" disabled={busy} onClick={() => void save()}>
              {busy ? text.saving : text.save}
            </Button>
          </>
        ) : (
          <AllSaved />
        )}
      </div>
    </div>
  )
}

export function ApprovalDeliverySettings() {
  const { client } = useRecruiting()
  const load = useCallback(() => client.getApprovalDelivery(), [client])
  const { state, reload } = useLoader(load)
  const statusId = useId()
  if (state.status === 'loading')
    return <p id={statusId} className="sk-bone rc-bone-text" role="status" aria-busy="true" />
  if (state.status === 'error')
    return (
      <p className="rc-error" role="alert">
        {text.loadFailed}{' '}
        <Button size="sm" variant="quiet" onClick={reload}>
          {text.retry}
        </Button>
      </p>
    )
  return (
    <ApprovalDeliveryForm view={state.data} onSave={(delivery) => client.setApprovalDelivery(delivery)} />
  )
}
