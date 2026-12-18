import { Hash, Plus } from '@phosphor-icons/react'
import { Command } from 'cmdk'
import { Popover } from 'radix-ui'
import { useEffect, useRef, useState } from 'react'
import { interpolate } from '../../i18n/format.js'
import { Button } from '../../ui/button.js'
import { searchFilter } from '../../ui/select.js'
import { messages } from './messages.js'
import type { SlackChannels } from './slack-channels-api.js'

const t = messages.agents.slack

export const LEAVE_MS = 300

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
  onChange,
}: {
  data: SlackChannels
  onAdd: (channelId: string) => Promise<SlackChannels>
  onRemove: (channelId: string) => Promise<SlackChannels>
  onChange: (data: SlackChannels) => void
}) {
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const [leaving, setLeaving] = useState<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current)
    },
    [],
  )
  const run = async (change: () => Promise<void>) => {
    setBusy(true)
    setFailed(false)
    try {
      await change()
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }
  const exclude = (id: string) => run(async () => onChange(await onAdd(id)))
  const include = (id: string) =>
    run(async () => {
      const next = await onRemove(id)
      setLeaving(id)
      timer.current = setTimeout(() => {
        setLeaving(null)
        onChange(next)
      }, LEAVE_MS)
    })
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
            <li
              key={channel.id}
              className={leaving === channel.id ? 'sg-slack-row is-leaving' : 'sg-slack-row'}
            >
              <Hash aria-hidden="true" className="sg-slack-hash" />
              <span className="sg-slack-name">{channel.name}</span>
              <span className="sg-slack-members">{membersText(channel.members)}</span>
              <Button
                size="sm"
                variant="quiet"
                disabled={busy || leaving !== null}
                aria-label={interpolate(t.removeLabel, { name: channel.name })}
                onClick={() => void include(channel.id)}
              >
                {t.remove}
              </Button>
            </li>
          ))}
        </ul>
      )}
      <div className="sg-slack-actions">
        <ChannelPicker
          options={data.options}
          disabled={busy || leaving !== null}
          onPick={(id) => void exclude(id)}
        />
      </div>
      {failed ? (
        <p className="sg-slack-failed" role="alert">
          {t.failed}
        </p>
      ) : null}
    </section>
  )
}
