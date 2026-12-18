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
  channels: [
    { id: 'C0EXAMPLE01', name: 'vendas', members: 32, addedAt: '2027-03-01T13:00:00.000Z' },
    { id: 'C0EXAMPLE02', name: 'atendimento', members: 27, addedAt: '2027-03-01T13:00:00.000Z' },
  ],
  options: [
    { id: 'C0EXAMPLE03', name: 'produto', members: 41 },
    { id: 'C0EXAMPLE04', name: 'engenharia', members: 38 },
    { id: 'C0EXAMPLE05', name: 'marketing', members: 19 },
    { id: 'C0EXAMPLE06', name: 'financeiro', members: 9 },
  ],
}

export const exampleSlackChannels = (): SlackChannels => example

function exampleChange(channelId: string, add: boolean): SlackChannels {
  const all = [...example.channels, ...example.options]
  const channel = all.find((item) => item.id === channelId)
  if (!channel) return example
  const channels = add
    ? [...example.channels, { ...channel, addedAt: new Date().toISOString() }]
    : example.channels.filter((item) => item.id !== channelId)
  const options = all
    .filter((item) => !channels.some((added) => added.id === item.id))
    .map(({ id, name, members }) => ({ id, name, members }))
    .sort((a, b) => b.members - a.members)
  example = { available: true, channels, options }
  return example
}

export const loadSlackChannels = (signal: AbortSignal) =>
  fetchJsonOr(slackChannelsPath, slackChannelsSchema, {
    signal,
    fallback: dev ? () => exampleSlackChannels() : undefined,
  })

async function change(
  path: string,
  init: RequestInit,
  channelId: string,
  add: boolean,
  fetcher: typeof fetch,
) {
  try {
    return await fetchJson(path, slackChannelsSchema, init, fetcher)
  } catch (error) {
    if (dev) return exampleChange(channelId, add)
    throw error
  }
}

export const addSlackChannel = (channelId: string, fetcher: typeof fetch = fetch) =>
  change(
    slackChannelsPath,
    { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ channelId }) },
    channelId,
    true,
    fetcher,
  )

export const removeSlackChannel = (channelId: string, fetcher: typeof fetch = fetch) =>
  change(
    `${slackChannelsPath}/${encodeURIComponent(channelId)}`,
    { method: 'DELETE' },
    channelId,
    false,
    fetcher,
  )
