import { Hash, Plus, WarningCircle } from '@phosphor-icons/react'
import { Command } from 'cmdk'
import { Popover } from 'radix-ui'
import { useState } from 'react'
import { useResource } from '../../api/use-resource.js'
import { interpolate } from '../../i18n/format.js'
import { Button } from '../../ui/button.js'
import { ConfirmPopover } from '../../ui/confirm-popover.js'
import { searchFilter } from '../../ui/select.js'
import { messages } from './messages.js'
import {
  addSlackChannel,
  loadSlackChannels,
  removeSlackChannel,
  type SlackChannels,
} from './slack-channels-api.js'

const t = messages.agents.slack

export const membersText = (count: number) =>
  count === 1 ? t.members.one : interpolate(t.members.other, { count: String(count) })

function ChannelPicker({
  options,
  disabled,
  onPick,
}: {
  options: SlackChannels['options']
  disabled: boolean
  onPick: (channelId: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  return (
    <Popover.Root
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (!next) setQuery('')
      }}
    >
      <Popover.Trigger asChild>
        <Button size="sm" disabled={disabled || options.length === 0}>
          <Plus aria-hidden="true" />
          {t.add}
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="start"
          sideOffset={4}
          collisionPadding={8}
          className="e-pop e-listbox-pop e-command-pop"
        >
          <Command filter={searchFilter} label={t.add} loop>
            <Command.Input
              className="e-command-input"
              placeholder={t.search}
              value={query}
              onValueChange={setQuery}
            />
            <Command.List className="e-listbox">
              <Command.Empty className="e-listbox-empty">{t.noneFound}</Command.Empty>
              {options.map((channel) => (
                <Command.Item
                  key={channel.id}
                  value={channel.id}
                  keywords={[channel.name]}
                  className="e-option"
                  onSelect={() => {
                    setOpen(false)
                    onPick(channel.id)
                  }}
                >
                  <span className="e-option-label">#{channel.name}</span>
                  <span className="sg-slack-members">{membersText(channel.members)}</span>
                </Command.Item>
              ))}
            </Command.List>
          </Command>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}

export function SlackChannelsView({
  data,
  onAdd,
  onRemove,
  initialPending = null,
}: {
  data: SlackChannels
  onAdd: (channelId: string) => Promise<void>
  onRemove: (channelId: string) => Promise<void>
  initialPending?: string | null
}) {
  const [pending, setPending] = useState<string | null>(initialPending)
  const [busy, setBusy] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const chosen = data.options.find((channel) => channel.id === pending)
  const run = async (channelId: string, action: (id: string) => Promise<void>) => {
    setBusy(channelId)
    setFailed(false)
    try {
      await action(channelId)
      setPending(null)
    } catch {
      setFailed(true)
    } finally {
      setBusy(null)
    }
  }
  return (
    <section className="sg-slack" aria-labelledby="sg-slack-title">
      <h4 id="sg-slack-title" className="sg-slack-title">
        {t.title}
      </h4>
      <p className="sg-slack-lead">{t.lead}</p>
      {data.channels.length === 0 ? (
        <p className="sg-slack-empty">{t.empty}</p>
      ) : (
        <ul className="sg-slack-list">
          {data.channels.map((channel) => (
            <li key={channel.id} className="sg-slack-row">
              <Hash aria-hidden="true" className="sg-slack-hash" />
              <span className="sg-slack-name">{channel.name}</span>
              <span className="sg-slack-members">{membersText(channel.members)}</span>
              <Button
                size="sm"
                variant="quiet"
                disabled={busy !== null}
                aria-label={interpolate(t.removeLabel, { name: channel.name })}
                onClick={() => void run(channel.id, onRemove)}
              >
                {busy === channel.id ? t.removing : t.remove}
              </Button>
            </li>
          ))}
        </ul>
      )}
      <div className="sg-slack-actions">
        <ConfirmPopover
          open={chosen !== undefined}
          onOpenChange={(next) => {
            if (!next) setPending(null)
          }}
          trigger={
            <span className="sg-slack-anchor">
              <ChannelPicker options={data.options} disabled={busy !== null} onPick={setPending} />
            </span>
          }
          title={interpolate(t.confirm.title, { name: chosen?.name ?? '' })}
          text={interpolate(t.confirm.text, { name: chosen?.name ?? '' })}
          aside={t.confirm.aside}
          confirmLabel={t.confirm.yes}
          cancelLabel={t.confirm.no}
          busy={busy !== null}
          error={failed && chosen ? t.failed : null}
          onConfirm={() => {
            if (chosen) void run(chosen.id, onAdd)
          }}
        />
      </div>
      {failed && !chosen ? (
        <p className="sg-agent-problem" role="alert">
          <WarningCircle aria-hidden="true" />
          {t.failed}
        </p>
      ) : null}
    </section>
  )
}

export function SlackChannelsPanel() {
  const resource = useResource(loadSlackChannels)
  const [saved, setSaved] = useState<SlackChannels | null>(null)
  if (resource.status !== 'ready') return null
  const data = saved ?? resource.data
  if (!data.available) return null
  return (
    <SlackChannelsView
      data={data}
      onAdd={async (id) => setSaved(await addSlackChannel(id))}
      onRemove={async (id) => setSaved(await removeSlackChannel(id))}
    />
  )
}
