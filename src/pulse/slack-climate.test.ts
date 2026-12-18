import { describe, expect, it } from 'vitest'
import { createFakeGateway } from '../agents/fake-gateway.js'
import { COMPANY_GROUP } from '../core/groups.js'
import type { Viewer } from '../core/types.js'
import { fixedLaunches } from '../launches/store.js'
import { SlackApiError } from '../slack/web-api.js'
import { ClimateSignals, ClimateSignalsError, slackGroups } from './signals.js'
import {
  collectMessages,
  createSlackMemberClient,
  type ExcludedChannel,
  extractDirectClimate,
  extractSlackClimate,
  memberChannelSource,
  privateLines,
  type SlackClimateClient,
  type SlackClimateRow,
  type SlackClimateStore,
  type SlackDirectClimateRow,
  type SlackDirectClimateStore,
  type SlackExcludedChannelStore,
  type SlackLine,
  type SlackMemberClient,
  type SlackMessageSource,
  sampleText,
  weeklySlackRows,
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
  leaderId: null as string | null,
}))
const slackIdOf = (personId: string) => `U${personId.toUpperCase()}AAAAA`

type Call = { method: string; channel?: string; token?: string }

function fakeClient(): SlackClimateClient & { calls: Call[] } {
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
    async userEmails() {
      return new Map(people.map((person) => [slackIdOf(person.id), person.workEmail]))
    },
  }
}

function fakeMembers(input: {
  member: Record<string, string[] | 'missing_scope'>
  channels: Record<string, SlackLine[]>
  refuses?: string[]
}): SlackMemberClient & { calls: Call[] } {
  const calls: Call[] = []
  return {
    calls,
    async memberChannels(token) {
      calls.push({ method: 'memberChannels', token })
      const member = input.member[token] ?? []
      if (member === 'missing_scope') throw new SlackApiError('users.conversations', 'missing_scope')
      return member.map((id) => ({ id, name: id.toLowerCase(), members: 10 }))
    },
    async history(token, channel) {
      calls.push({ method: 'history', channel, token })
      if (input.refuses?.includes(token)) throw new SlackApiError('conversations.history', 'missing_scope')
      return input.channels[channel] ?? []
    },
  }
}

const readers = (...tokens: string[]) =>
  tokens.map((token, index) => ({ personId: `p${index + 1}`, slackUserId: `U${index}`, token }))

function memoryExcluded(
  initial: ExcludedChannel[] = [],
): SlackExcludedChannelStore & { items: ExcludedChannel[] } {
  const items = [...initial]
  return {
    items,
    async list() {
      return [...items]
    },
    async add(channel) {
      items.push({ id: channel.id, name: channel.name, addedAt: '2027-03-01T00:00:00.000Z' })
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
  it('reads each public channel of the connected people once, with one member token, leaving out the channels Gente took out', async () => {
    const members = fakeMembers({
      member: {
        'xoxp-ana': ['CSALES0001', 'CFUN000001'],
        'xoxp-bia': ['CSALES0001', 'COUT000001'],
      },
      channels: {
        CSALES0001: [line('p1', 'semana puxada', '1')],
        CFUN000001: [line('p2', 'olha meu gato', '2')],
        COUT000001: [line('p3', 'fora do clima', '3')],
      },
    })
    const lines = await collectMessages(
      {
        client: fakeClient(),
        sources: [
          memberChannelSource({
            connected: async () => readers('xoxp-ana', 'xoxp-bia'),
            client: members,
            excluded: memoryExcluded([{ id: 'COUT000001', name: 'fora', addedAt: '' }]),
          }),
        ],
      },
      { people, from: '2027-02-23', to: '2027-03-01' },
    )
    expect([...lines]).toEqual([
      ['p1', ['semana puxada']],
      ['p2', ['olha meu gato']],
    ])
    expect(
      members.calls.filter((call) => call.method === 'history').map((call) => [call.channel, call.token]),
    ).toEqual([
      ['CSALES0001', 'xoxp-ana'],
      ['CFUN000001', 'xoxp-ana'],
    ])
  })

  it('skips a person without the channel scope and tries the next member when a token is refused, without failing', async () => {
    const members = fakeMembers({
      member: {
        'xoxp-old': 'missing_scope',
        'xoxp-ana': ['CSALES0001'],
        'xoxp-bia': ['CSALES0001', 'CFUN000001'],
      },
      channels: { CSALES0001: [line('p1', 'semana puxada', '1')], CFUN000001: [line('p2', 'gato', '2')] },
      refuses: ['xoxp-ana'],
    })
    const lines = await collectMessages(
      {
        client: fakeClient(),
        sources: [
          memberChannelSource({
            connected: async () => readers('xoxp-old', 'xoxp-ana', 'xoxp-bia'),
            client: members,
            excluded: memoryExcluded(),
          }),
        ],
      },
      { people, from: '2027-02-23', to: '2027-03-01' },
    )
    expect([...lines]).toEqual([
      ['p1', ['semana puxada']],
      ['p2', ['gato']],
    ])
  })

  it('reads nothing while nobody is connected', async () => {
    const members = fakeMembers({ member: {}, channels: {} })
    const lines = await collectMessages(
      {
        client: fakeClient(),
        sources: [
          memberChannelSource({ connected: async () => [], client: members, excluded: memoryExcluded() }),
        ],
      },
      { people, from: '2027-02-23', to: '2027-03-01' },
    )
    expect(lines.size).toBe(0)
    expect(members.calls).toEqual([])
  })

  it('takes a second source through the same rules, keeping only people of the company', async () => {
    const client = fakeClient()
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
  const salesClient = fakeClient()
  const salesSource = () =>
    memberChannelSource({
      connected: async () => readers('xoxp-ana'),
      client: fakeMembers({ member: { 'xoxp-ana': ['CSALES0001'] }, channels: { CSALES0001: channelLines } }),
      excluded: memoryExcluded(),
    })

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
        sources: [salesSource()],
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
      sources: [salesSource()],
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

describe('slack member client', () => {
  it('reads with the person token and waits when Slack limits the rate', async () => {
    const waits: number[] = []
    const tokens: (string | null)[] = []
    let calls = 0
    const client = createSlackMemberClient({
      sleep: async (ms) => {
        waits.push(ms)
      },
      fetch: async (_url, init) => {
        calls += 1
        tokens.push(new Headers(init?.headers).get('authorization'))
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
    expect(await client.history('xoxp-ana', 'CSALES0001', 0, 10)).toEqual([
      { user: 'U1', text: 'oi', ts: '1' },
    ])
    expect(waits).toEqual([1000, 2000])
    expect(new Set(tokens)).toEqual(new Set(['Bearer xoxp-ana']))
  })

  it('reads the week replies of threads, even when the thread started before the week', async () => {
    const week = 7 * 24 * 60 * 60
    const oldest = 2 * week
    const latest = 3 * week
    const calls: { method: string; body: URLSearchParams }[] = []
    const client = createSlackMemberClient({
      sleep: async () => {},
      fetch: async (url, init) => {
        const method = String(url).split('/').pop() ?? ''
        const body = new URLSearchParams(String(init?.body))
        calls.push({ method, body })
        if (method === 'conversations.history')
          return Response.json({
            ok: true,
            messages: [
              {
                user: 'U1',
                text: 'abriu na semana',
                ts: String(oldest + 10),
                thread_ts: String(oldest + 10),
                reply_count: 2,
                latest_reply: String(oldest + 30),
              },
              {
                user: 'U2',
                text: 'abriu antes',
                ts: String(oldest - 100),
                thread_ts: String(oldest - 100),
                reply_count: 1,
                latest_reply: String(oldest + 50),
              },
              {
                user: 'U3',
                text: 'parada',
                ts: String(oldest - 200),
                thread_ts: String(oldest - 200),
                reply_count: 4,
                latest_reply: String(oldest - 150),
              },
            ],
          })
        const parent = body.get('ts')
        if (parent === String(oldest + 10))
          return Response.json({
            ok: true,
            messages: [
              {
                user: 'U1',
                text: 'abriu na semana',
                ts: String(oldest + 10),
                thread_ts: String(oldest + 10),
              },
              { user: 'U4', text: 'resposta um', ts: String(oldest + 20), thread_ts: String(oldest + 10) },
              {
                user: 'U5',
                text: 'robô',
                ts: String(oldest + 25),
                thread_ts: String(oldest + 10),
                bot_id: 'B1',
              },
            ],
          })
        return Response.json({
          ok: true,
          messages: [
            { user: 'U6', text: 'resposta dois', ts: String(oldest + 50), thread_ts: String(oldest - 100) },
          ],
        })
      },
    })
    expect(await client.history('xoxp-ana', 'CSALES0001', oldest, latest)).toEqual([
      { user: 'U1', text: 'abriu na semana', ts: String(oldest + 10) },
      { user: 'U4', text: 'resposta um', ts: String(oldest + 20) },
      { user: 'U6', text: 'resposta dois', ts: String(oldest + 50) },
    ])
    expect(calls[0]?.body.get('oldest')).toBe(String(oldest - week))
    expect(
      calls.filter((call) => call.method === 'conversations.replies').map((call) => call.body.get('ts')),
    ).toEqual([String(oldest + 10), String(oldest - 100)])
  })
})

describe('slack channels Gente takes out of the climate', () => {
  const gente = { personId: 'p1', roles: ['people_team'] } as unknown as Viewer
  const leader = { personId: 'p2', roles: ['leader'] } as unknown as Viewer

  function signalsWith(excluded: SlackExcludedChannelStore, client: SlackClimateClient) {
    return new ClimateSignals({
      slack: { client, excluded, climate: memoryClimate() },
      launches: { get: async (key: string) => ({ key, enabled: true }) },
    } as unknown as ConstructorParameters<typeof ClimateSignals>[0])
  }

  it('starts empty, takes a channel out and puts it back', async () => {
    const excluded = memoryExcluded()
    const signals = signalsWith(excluded, fakeClient())
    const empty = await signals.slackChannels(gente)
    expect(empty.channels).toEqual([])
    expect(empty.options.map((channel) => channel.id)).toEqual(['CFUN000001', 'CSALES0001'])
    const out = await signals.excludeSlackChannel(gente, 'CSALES0001')
    expect(out.channels.map((channel) => [channel.name, channel.members])).toEqual([['vendas', 30]])
    expect(out.options.map((channel) => channel.id)).toEqual(['CFUN000001'])
    await signals.includeSlackChannel(gente, 'CSALES0001')
    expect(excluded.items).toEqual([])
  })

  it('refuses anyone outside Gente and channels that are not public', async () => {
    const signals = signalsWith(memoryExcluded(), fakeClient())
    await expect(signals.excludeSlackChannel(leader, 'CSALES0001')).rejects.toBeInstanceOf(
      ClimateSignalsError,
    )
    await expect(signals.excludeSlackChannel(gente, 'CPRIVATE01')).rejects.toBeInstanceOf(ClimateSignalsError)
    await expect(signals.includeSlackChannel(gente, 'CSALES0001')).rejects.toBeInstanceOf(ClimateSignalsError)
  })
})

function memoryDirect(): SlackDirectClimateStore & { rows: SlackDirectClimateRow[] } {
  const rows: SlackDirectClimateRow[] = []
  return {
    rows,
    async has(day) {
      return rows.some((row) => row.day === day)
    },
    async save(items) {
      rows.push(...items)
    },
    async since(day) {
      return rows.filter((row) => row.day >= day)
    },
  }
}

describe('climate from the direct messages read for the day', () => {
  const dayLines = people.map((person, index) => ({
    conversation: `D${index}`,
    user: slackIdOf(person.id),
    text: `${person.name} está cansado, fala com ${people[(index + 1) % 7]?.workEmail}`,
    ts: `${index}`,
  }))
  const outsider = { conversation: 'D9', user: 'UNOTKNOWN', text: 'de fora', ts: '99' }
  const conversations = [
    ...people.map((person, index) => ({
      id: `D${index}`,
      participants: [slackIdOf(person.id), slackIdOf(people[(index + 1) % 7]?.id ?? '')],
    })),
    { id: 'D9', participants: ['UNOTKNOWN', slackIdOf('p1')] },
  ]
  const none = new Set<string>()

  it('uses what the reader handed over, with the same 5-author rule and nothing per person', async () => {
    const gateway = createFakeGateway()
    gateway.answer('pulse.slack_climate', () => ({ sentiment: 3, themes: ['Reconhecimento', 'Gil Hora'] }))
    const client = fakeClient()
    const climate = memoryDirect()
    const rows = await extractDirectClimate(
      { client, climate, gateway, actions },
      {
        day: { day: '2027-03-01', conversations, lines: [...dayLines, outsider, ...dayLines.slice(0, 1)] },
        people,
        teams,
        sensitive: none,
      },
    )
    expect(rows.map((row) => row.key).sort()).toEqual([COMPANY_GROUP, sales].sort())
    for (const row of rows) {
      expect(Object.keys(row).sort()).toEqual(['authors', 'day', 'key', 'sentiment', 'teamId', 'themes'])
      expect(row.themes).toEqual(['reconhecimento'])
      expect(row.authors).toBe(7)
    }
    expect(climate.rows).toEqual(rows)
    expect(client.calls.some((call) => call.method === 'history')).toBe(false)
    for (const call of gateway.calls) {
      expect(call.prompt).not.toMatch(/Marcos|Bruna|Lima|example\.com|de fora/)
      expect(call.system).toContain('direct messages during one day')
    }
  })

  it('keeps out every conversation with Gente, an admin or a leader in the reporting line, as the Meu Slack screen promises', async () => {
    const emails = new Map(people.map((person) => [slackIdOf(person.id), person.workEmail]))
    const ranked = people.map((person) =>
      person.id === 'p2'
        ? { ...person, leaderId: 'p3' }
        : person.id === 'p3'
          ? { ...person, leaderId: 'p4' }
          : person,
    )
    const line = (conversation: string, author: string) => ({
      conversation,
      user: slackIdOf(author),
      text: `${author} em ${conversation}`,
      ts: `${conversation}-${author}`,
    })
    const day = {
      day: '2027-03-01',
      conversations: [
        { id: 'DGENTE', participants: [slackIdOf('p1'), slackIdOf('p5')] },
        { id: 'DCHAIN', participants: [slackIdOf('p2'), slackIdOf('p4')] },
        { id: 'GPEERS', participants: [slackIdOf('p6'), slackIdOf('p7'), slackIdOf('p1')] },
        { id: 'GWITHGENTE', participants: [slackIdOf('p6'), slackIdOf('p7'), slackIdOf('p5')] },
        { id: 'DUNKNOWN', participants: [slackIdOf('p6'), 'UNOTKNOWN'] },
      ],
      lines: [
        line('DGENTE', 'p1'),
        line('DGENTE', 'p5'),
        line('DCHAIN', 'p2'),
        line('DCHAIN', 'p4'),
        line('GPEERS', 'p6'),
        line('GWITHGENTE', 'p6'),
        line('DUNKNOWN', 'p6'),
      ],
    }
    const kept = privateLines({
      day,
      emails,
      people: ranked,
      sensitive: new Set(['p5']),
    })
    expect(kept.lines.map((item) => item.text)).toEqual(['p6 em GPEERS'])
  })

  it('keeps out a team below 5 authors and reads a day only once', async () => {
    const gateway = createFakeGateway({ 'pulse.slack_climate': { sentiment: 4, themes: [] } })
    const climate = memoryDirect()
    const deps = { client: fakeClient(), climate, gateway, actions }
    const few = { day: '2027-03-02', conversations, lines: dayLines.slice(0, 4) }
    expect(await extractDirectClimate(deps, { day: few, people, teams, sensitive: none })).toEqual([])
    expect(gateway.calls).toHaveLength(0)
    const day = { day: '2027-03-03', conversations, lines: dayLines }
    await extractDirectClimate(deps, { day, people, teams, sensitive: none })
    const calls = gateway.calls.length
    expect(await extractDirectClimate(deps, { day, people, teams, sensitive: none })).toEqual([])
    expect(gateway.calls.length).toBe(calls)
  })

  it('joins the days of the week with the channels into one Slack value per team', () => {
    const channel: SlackClimateRow = {
      week: '2027-03-08',
      key: sales,
      teamId: sales,
      sentiment: 4,
      themes: ['prazo curto'],
      authors: 6,
    }
    const day = (date: string, sentiment: number, themes: string[]): SlackDirectClimateRow => ({
      day: date,
      key: sales,
      teamId: sales,
      sentiment,
      themes,
      authors: 5,
    })
    const rows = weeklySlackRows({
      channels: [channel],
      direct: [
        day('2027-03-02', 3, ['carga de trabalho']),
        day('2027-03-05', 2, ['carga de trabalho']),
        day('2027-02-20', 1, ['fora da janela']),
      ],
      weeks: ['2027-03-08', '2027-03-01'],
    })
    const week = rows.find((row) => row.week === '2027-03-08')
    expect(week?.sentiment).toBeCloseTo((4 * 6 + 3 * 5 + 2 * 5) / 16)
    expect(week?.themes).toEqual(['carga de trabalho', 'prazo curto'])
    expect(week?.authors).toBe(6)
    expect(rows.filter((row) => row.week === '2027-03-01')).toEqual([])
  })

  it('reads with the direct messages switch on by default, and nothing while either switch is off', async () => {
    const read = async (enabled: Record<string, boolean>) => {
      const gateway = createFakeGateway({ 'pulse.slack_climate': { sentiment: 4, themes: [] } })
      const direct = memoryDirect()
      const signals = new ClimateSignals({
        slack: {
          client: fakeClient(),
          excluded: memoryExcluded(),
          climate: memoryClimate(),
          direct,
          roles: { holders: async () => [] },
        },
        launches: fixedLaunches(
          Object.fromEntries(Object.entries(enabled).map(([key, value]) => [key, { enabled: value }])),
        ),
        core: {
          listPeople: async () => people.map((person) => ({ ...person, status: 'active' })),
          listTeams: async () => teams,
        },
        gateway,
        actions,
      } as unknown as ConstructorParameters<typeof ClimateSignals>[0])
      await signals.readDirectDay({ day: '2027-03-01', conversations, lines: dayLines })
      return direct.rows.length
    }
    expect(await read({ climate_signals: true })).toBeGreaterThan(0)
    expect(await read({ climate_signals: false })).toBe(0)
    expect(await read({ climate_signals: true, slack_direct_climate: false })).toBe(0)
  })
})
