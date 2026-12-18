import { describe, expect, it } from 'vitest'
import { createFakeGateway } from '../agents/fake-gateway.js'
import { COMPANY_GROUP } from '../core/groups.js'
import type { Viewer } from '../core/types.js'
import { ClimateSignals, ClimateSignalsError, slackGroups } from './signals.js'
import {
  type AllowedChannel,
  channelSource,
  collectMessages,
  createSlackClimateClient,
  extractSlackClimate,
  type SlackChannelStore,
  type SlackClimateClient,
  type SlackClimateRow,
  type SlackClimateStore,
  type SlackLine,
  type SlackMessageSource,
  sampleText,
} from './slack-climate.js'

const sales = '00000000-0000-4000-8000-00000000a001'
const care = '00000000-0000-4000-8000-00000000a002'
const salesSouth = '00000000-0000-4000-8000-00000000a003'
const teams = [
  { id: sales, name: 'Vendas', parentId: null },
  { id: care, name: 'Atendimento', parentId: null },
  { id: salesSouth, name: 'Vendas Sul', parentId: sales },
]
const names = ['Marcos Lima', 'Bruna Prado', 'Caio Reis', 'Dora Alves', 'Edu Faria', 'Fabi Gomes', 'Gil Hora']
const people = names.map((name, index) => ({
  id: `p${index + 1}`,
  name,
  preferredName: null,
  workEmail: `${name.split(' ')[0]?.toLowerCase()}@example.com`,
  teamId: index < 5 ? sales : salesSouth,
}))
const slackIdOf = (personId: string) => `U${personId.toUpperCase()}AAAAA`

type Call = { method: string; channel?: string }

function fakeClient(input: {
  channels: Record<string, SlackLine[]>
}): SlackClimateClient & { calls: Call[] } {
  const calls: Call[] = []
  return {
    calls,
    async publicChannels() {
      calls.push({ method: 'publicChannels' })
      return [
        { id: 'CSALES0001', name: 'vendas', members: 30 },
        { id: 'CFUN000001', name: 'outros-assuntos', members: 90 },
      ]
    },
    async join(channel) {
      calls.push({ method: 'join', channel })
    },
    async leave(channel) {
      calls.push({ method: 'leave', channel })
    },
    async history(channel) {
      calls.push({ method: 'history', channel })
      return input.channels[channel] ?? []
    },
    async userEmails() {
      return new Map(people.map((person) => [slackIdOf(person.id), person.workEmail]))
    },
  }
}

function memoryChannels(initial: AllowedChannel[] = []): SlackChannelStore & { items: AllowedChannel[] } {
  const items = [...initial]
  return {
    items,
    async list() {
      return [...items]
    },
    async add(channel) {
      items.push({ id: channel.id, name: channel.name, addedAt: '2027-03-01T00:00:00.000Z', joinedAt: null })
    },
    async markJoined(id) {
      const item = items.find((channel) => channel.id === id)
      if (item && item.joinedAt === null) item.joinedAt = '2027-03-01T00:00:00.000Z'
    },
    async remove(id) {
      const index = items.findIndex((item) => item.id === id)
      if (index < 0) return false
      items.splice(index, 1)
      return true
    },
  }
}

function memoryClimate(): SlackClimateStore & { rows: SlackClimateRow[] } {
  const rows: SlackClimateRow[] = []
  return {
    rows,
    async has(week) {
      return rows.some((row) => row.week === week)
    },
    async save(items) {
      rows.push(...items)
    },
    async since(week) {
      return rows.filter((row) => row.week >= week)
    },
  }
}

const line = (personId: string, text: string, ts: string): SlackLine => ({
  user: slackIdOf(personId),
  text,
  ts,
})
const actions = { record: async () => undefined }

describe('slack climate collection', () => {
  it('reads only the channels Gente added and never joins one by itself', async () => {
    const client = fakeClient({
      channels: {
        CSALES0001: [line('p1', 'semana puxada', '1')],
        CFUN000001: [line('p2', 'olha meu gato', '2')],
      },
    })
    const lines = await collectMessages(
      {
        client,
        sources: [
          channelSource(
            client,
            memoryChannels([
              { id: 'CSALES0001', name: 'vendas', addedAt: '', joinedAt: '2027-02-01T00:00:00.000Z' },
            ]),
          ),
        ],
      },
      { people, from: '2027-02-23', to: '2027-03-01' },
    )
    expect([...lines]).toEqual([['p1', ['semana puxada']]])
    expect(client.calls.filter((call) => call.method === 'history').map((call) => call.channel)).toEqual([
      'CSALES0001',
    ])
    expect(client.calls.some((call) => call.method === 'join')).toBe(false)
  })

  it('skips a saved channel the Colmeia has not joined yet', async () => {
    const client = fakeClient({ channels: { CSALES0001: [line('p1', 'semana puxada', '1')] } })
    const lines = await collectMessages(
      {
        client,
        sources: [
          channelSource(
            client,
            memoryChannels([{ id: 'CSALES0001', name: 'vendas', addedAt: '', joinedAt: null }]),
          ),
        ],
      },
      { people, from: '2027-02-23', to: '2027-03-01' },
    )
    expect(lines.size).toBe(0)
    expect(client.calls.some((call) => call.method === 'history')).toBe(false)
  })

  it('reads nothing while the list is empty', async () => {
    const client = fakeClient({ channels: { CSALES0001: [line('p1', 'semana puxada', '1')] } })
    const lines = await collectMessages(
      { client, sources: [channelSource(client, memoryChannels())] },
      { people, from: '2027-02-23', to: '2027-03-01' },
    )
    expect(lines.size).toBe(0)
    expect(client.calls.some((call) => call.method === 'history' || call.method === 'join')).toBe(false)
  })

  it('takes a second source through the same rules, keeping only people of the company', async () => {
    const client = fakeClient({ channels: {} })
    const other: SlackMessageSource = {
      name: 'other',
      read: async () => [
        { conversation: 'X1', line: line('p2', 'dia corrido', '5') },
        { conversation: 'X1', line: line('p2', 'dia corrido', '5') },
        { conversation: 'X1', line: { user: 'UOUTSIDER', text: 'de fora', ts: '6' } },
      ],
    }
    const broken: SlackMessageSource = {
      name: 'broken',
      read: async () => {
        throw new Error('invalid_auth')
      },
    }
    const lines = await collectMessages(
      { client, sources: [broken, other] },
      { people, from: '2027-02-23', to: '2027-03-01' },
    )
    expect([...lines]).toEqual([['p2', ['dia corrido']]])
  })
})

describe('slack climate extraction', () => {
  const channelLines = people.map((person, index) =>
    line(
      person.id,
      `${person.name} disse que a semana foi pesada com ${people[(index + 1) % 7]?.workEmail}`,
      `${index}`,
    ),
  )
  const salesClient = fakeClient({ channels: { CSALES0001: channelLines } })

  it('keeps only groups with 5 authors or more, without names, quotes or anything per person', async () => {
    const gateway = createFakeGateway()
    gateway.answer('pulse.slack_climate', () => ({
      sentiment: 2,
      themes: ['Carga de trabalho', 'Marcos sem tempo', '"prazo curto"'],
    }))
    const climate = memoryClimate()
    const rows = await extractSlackClimate(
      {
        client: salesClient,
        sources: [
          channelSource(
            salesClient,
            memoryChannels([
              { id: 'CSALES0001', name: 'vendas', addedAt: '', joinedAt: '2027-02-01T00:00:00.000Z' },
            ]),
          ),
        ],
        climate,
        gateway,
        actions,
      },
      { week: '2027-03-01', today: '2027-03-01', people, teams },
    )
    expect(rows.map((row) => row.key).sort()).toEqual([COMPANY_GROUP, sales].sort())
    expect(climate.rows).toEqual(rows)
    for (const row of rows) {
      expect(row.themes).toEqual(['carga de trabalho'])
      expect(row.authors).toBeGreaterThanOrEqual(5)
      expect(Object.keys(row).sort()).toEqual(['authors', 'key', 'sentiment', 'teamId', 'themes', 'week'])
    }
    expect(rows.find((row) => row.key === salesSouth || row.key === care)).toBeUndefined()
    for (const call of gateway.calls) {
      expect(call.prompt).not.toMatch(/Marcos|Bruna|Lima|example\.com/)
    }
  })

  it('reads a week only once', async () => {
    const gateway = createFakeGateway({ 'pulse.slack_climate': { sentiment: 3, themes: [] } })
    const climate = memoryClimate()
    const deps = {
      client: salesClient,
      sources: [
        channelSource(
          salesClient,
          memoryChannels([
            { id: 'CSALES0001', name: 'vendas', addedAt: '', joinedAt: '2027-02-01T00:00:00.000Z' },
          ]),
        ),
      ],
      climate,
      gateway,
      actions,
    }
    const input = { week: '2027-03-01', today: '2027-03-01', people, teams }
    await extractSlackClimate(deps, input)
    const calls = gateway.calls.length
    expect(await extractSlackClimate(deps, input)).toEqual([])
    expect(gateway.calls.length).toBe(calls)
  })

  it('samples every author fairly and hides mentions', () => {
    const text = sampleText(
      new Map([
        ['a', ['oi <@U123>', 'segundo']],
        ['b', ['outro']],
      ]),
      100,
    )
    expect(text).not.toContain('U123')
    expect(text.split('\n')).toEqual(['segundo', 'outro', 'oi @pessoa'])
  })
})

describe('slack climate signal', () => {
  it('compares the week with the 3 weeks before', () => {
    const row = (week: string, sentiment: number): SlackClimateRow => ({
      week,
      key: sales,
      teamId: sales,
      sentiment,
      themes: ['carga de trabalho'],
      authors: 6,
    })
    const [group] = slackGroups({
      teams,
      rows: [
        row('2027-01-25', 1),
        row('2027-02-08', 4),
        row('2027-02-15', 4),
        row('2027-02-22', 4),
        row('2027-03-01', 3),
      ],
      week: '2027-03-01',
    })
    expect(group?.signal).toMatchObject({ source: 'slack', current: 3, previous: 4, answers: 6 })
    expect(group?.teamName).toBe('Vendas')
  })
})

describe('slack client', () => {
  it('waits and tries again when Slack limits the rate', async () => {
    const waits: number[] = []
    let calls = 0
    const client = createSlackClimateClient('bot', {
      sleep: async (ms) => {
        waits.push(ms)
      },
      fetch: async () => {
        calls += 1
        if (calls < 3) return new Response('', { status: 429 })
        return Response.json({
          ok: true,
          messages: [
            { user: 'U1', text: 'oi', ts: '1' },
            { user: 'U2', text: 'robô', ts: '2', bot_id: 'B1' },
            { user: 'U3', text: 'entrou', ts: '3', subtype: 'channel_join' },
          ],
        })
      },
    })
    expect(await client.history('CSALES0001', 0, 1)).toEqual([{ user: 'U1', text: 'oi', ts: '1' }])
    expect(waits).toEqual([1000, 2000])
  })
})

describe('slack channels Gente chooses', () => {
  const gente = { personId: 'p1', roles: ['people_team'] } as unknown as Viewer
  const leader = { personId: 'p2', roles: ['leader'] } as unknown as Viewer

  function signalsWith(channels: SlackChannelStore, client: SlackClimateClient, enabled = true) {
    const launch = { enabled }
    const signals = new ClimateSignals({
      slack: { client, channels, climate: memoryClimate() },
      launches: { get: async () => ({ key: 'climate_signals', ...launch }) },
    } as unknown as ConstructorParameters<typeof ClimateSignals>[0])
    return Object.assign(signals, { launch })
  }

  const joins = (client: ReturnType<typeof fakeClient>) =>
    client.calls.filter((call) => call.method === 'join').map((call) => call.channel)

  it('joins a channel when Gente adds it with the reading on and leaves when Gente removes it', async () => {
    const client = fakeClient({ channels: {} })
    const channels = memoryChannels()
    const signals = signalsWith(channels, client)
    const added = await signals.addSlackChannel(gente, 'CSALES0001')
    expect(added.channels.map((channel) => [channel.name, channel.joinedAt !== null])).toEqual([
      ['vendas', true],
    ])
    expect(added.options.map((channel) => channel.id)).toEqual(['CFUN000001'])
    expect(joins(client)).toEqual(['CSALES0001'])
    await signals.removeSlackChannel(gente, 'CSALES0001')
    expect(channels.items).toEqual([])
    expect(client.calls.filter((call) => call.method === 'leave').map((call) => call.channel)).toEqual([
      'CSALES0001',
    ])
  })

  it('keeps a channel saved without joining while the reading is off, and joins when Gente turns it on', async () => {
    const client = fakeClient({ channels: {} })
    const channels = memoryChannels()
    const signals = signalsWith(channels, client, false)
    const added = await signals.addSlackChannel(gente, 'CSALES0001')
    expect(added.enabled).toBe(false)
    expect(added.channels.map((channel) => channel.joinedAt)).toEqual([null])
    expect(joins(client)).toEqual([])
    await expect(signals.joinSlackChannels(gente)).rejects.toBeInstanceOf(ClimateSignalsError)
    expect(joins(client)).toEqual([])
    signals.launch.enabled = true
    const joined = await signals.joinSlackChannels(gente)
    expect(joins(client)).toEqual(['CSALES0001'])
    expect(joined.channels.every((channel) => channel.joinedAt !== null)).toBe(true)
    await signals.joinSlackChannels(gente)
    expect(joins(client)).toEqual(['CSALES0001'])
  })

  it('takes out a channel it never joined without leaving it', async () => {
    const client = fakeClient({ channels: {} })
    const channels = memoryChannels()
    const signals = signalsWith(channels, client, false)
    await signals.addSlackChannel(gente, 'CSALES0001')
    await signals.removeSlackChannel(gente, 'CSALES0001')
    expect(channels.items).toEqual([])
    expect(client.calls.some((call) => call.method === 'leave')).toBe(false)
  })

  it('refuses anyone outside Gente and channels that are not public', async () => {
    const client = fakeClient({ channels: {} })
    const signals = signalsWith(memoryChannels(), client)
    await expect(signals.addSlackChannel(leader, 'CSALES0001')).rejects.toBeInstanceOf(ClimateSignalsError)
    await expect(signals.addSlackChannel(gente, 'CPRIVATE01')).rejects.toBeInstanceOf(ClimateSignalsError)
    await expect(signals.joinSlackChannels(leader)).rejects.toBeInstanceOf(ClimateSignalsError)
    expect(client.calls.some((call) => call.method === 'join')).toBe(false)
  })
})
