import { z } from 'zod'
import { fetchJson, fetchJsonOr } from '../../api/fetch-json.js'

export const slackChannelsPath = '/api/pulse/signals/slack-channels'

const channelSchema = z.object({ id: z.string(), name: z.string(), members: z.number().int() })

export const slackChannelsSchema = z.object({
  available: z.boolean(),
  channels: z.array(channelSchema.extend({ addedAt: z.string() })),
  options: z.array(channelSchema),
})
export type SlackChannels = z.infer<typeof slackChannelsSchema>

const dev = import.meta.env.DEV

let example: SlackChannels = {
  available: true,
  channels: [{ id: 'C0EXAMPLE06', name: 'financeiro', members: 9, addedAt: '2027-03-01T13:00:00.000Z' }],
  options: [
    { id: 'C0EXAMPLE03', name: 'produto', members: 41 },
    { id: 'C0EXAMPLE04', name: 'engenharia', members: 38 },
    { id: 'C0EXAMPLE01', name: 'vendas', members: 32 },
    { id: 'C0EXAMPLE05', name: 'marketing', members: 19 },
  ],
}

export const exampleSlackChannels = (): SlackChannels => example

function exampleChange(channelId: string, change: 'add' | 'remove'): SlackChannels {
  const all = [...example.channels, ...example.options]
  const channel = all.find((item) => item.id === channelId)
  const channels =
    change === 'add' && channel
      ? [...example.channels, { ...channel, addedAt: new Date().toISOString() }]
      : example.channels.filter((item) => item.id !== channelId)
  const options = all
    .filter((item) => !channels.some((added) => added.id === item.id))
    .map(({ id, name, members }) => ({ id, name, members }))
    .sort((a, b) => b.members - a.members)
  example = { ...example, channels, options }
  return example
}

export const loadSlackChannels = (signal: AbortSignal) =>
  fetchJsonOr(slackChannelsPath, slackChannelsSchema, {
    signal,
    fallback: dev ? () => exampleSlackChannels() : undefined,
  })

async function send(
  path: string,
  init: RequestInit,
  fallback: () => SlackChannels,
  fetcher: typeof fetch,
): Promise<SlackChannels> {
  try {
    return await fetchJson(path, slackChannelsSchema, init, fetcher)
  } catch (error) {
    if (dev) return fallback()
    throw error
  }
}

export const addSlackChannel = (channelId: string, fetcher: typeof fetch = fetch) =>
  send(
    slackChannelsPath,
    { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ channelId }) },
    () => exampleChange(channelId, 'add'),
    fetcher,
  )

export const removeSlackChannel = (channelId: string, fetcher: typeof fetch = fetch) =>
  send(
    `${slackChannelsPath}/${encodeURIComponent(channelId)}`,
    { method: 'DELETE' },
    () => exampleChange(channelId, 'remove'),
    fetcher,
  )
