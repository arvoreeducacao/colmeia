import { describe, expect, it } from 'vitest'
import { people } from '../core/fixtures.js'
import { base, davi, mcpHarness as setup } from './harness.js'
import { mcpTools } from './index.js'

describe('MCP endpoint', () => {
  it('asks for a token and points to the resource metadata', async () => {
    const { app } = setup()
    const missing = await app.request('/mcp', { method: 'POST', body: '{}' })
    expect(missing.status).toBe(401)
    expect(missing.headers.get('www-authenticate')).toBe(
      `Bearer resource_metadata="${base}/.well-known/oauth-protected-resource/mcp"`,
    )
    const invalid = await app.request('/mcp', {
      method: 'POST',
      headers: { authorization: 'Bearer mcp_at_nope' },
      body: '{}',
    })
    expect(invalid.headers.get('www-authenticate')).toContain('error="invalid_token"')
  })

  it('refuses requests from another origin and only takes POST', async () => {
    const { rpc, app } = setup()
    const { response } = await rpc(people.analyst, 'ping', undefined, { origin: 'https://evil.example.com' })
    expect(response.status).toBe(403)
    expect((await app.request('/mcp')).status).toBe(405)
  })

  it('initializes with a protocol version both sides speak', async () => {
    const { rpc } = setup()
    const { body } = await rpc(people.analyst, 'initialize', {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'test', version: '1' },
    })
    expect(body.result).toMatchObject({
      protocolVersion: '2025-06-18',
      capabilities: { tools: {} },
      serverInfo: { name: 'colmeia' },
    })
    const future = await rpc(people.analyst, 'initialize', { protocolVersion: '2099-01-01' })
    expect(future.body.result?.protocolVersion).toBe('2025-11-25')
  })

  it('accepts notifications without an answer and rejects unknown methods', async () => {
    const { app, rpc, tokenFor } = setup()
    const notification = await app.request('/mcp', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${await tokenFor(people.analyst)}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
    })
    expect(notification.status).toBe(202)
    const { body } = await rpc(people.analyst, 'resources/list')
    expect(body.error?.code).toBe(-32601)
  })

  it('lists every tool with an object input schema and hints', async () => {
    const { rpc } = setup()
    const { body } = await rpc(people.analyst, 'tools/list')
    const tools = body.result?.tools as { name: string; inputSchema: { type: string }; annotations: object }[]
    expect(tools.map((tool) => tool.name)).toEqual(mcpTools.map((tool) => tool.name))
    for (const tool of tools) expect(tool.inputSchema.type).toBe('object')
    expect(tools.find((tool) => tool.name === 'get_my_profile')?.annotations).toMatchObject({
      readOnlyHint: true,
      destructiveHint: false,
    })
    expect(tools.find((tool) => tool.name === 'request_time_off')?.annotations).toMatchObject({
      readOnlyHint: false,
    })
  })

  it('reads my profile and protected fields only when asked, with the MCP purpose', async () => {
    const { call, reads } = setup()
    const plain = await call(people.analyst, 'get_my_profile')
    expect(plain.data).toMatchObject({
      person: { name: 'Davi Teste', positionTitle: 'SDR', teamName: 'Vendas' },
      leader: { id: people.manager, name: 'Carla Teste' },
      roles: ['employee'],
      fields: [],
    })
    expect(reads).toEqual([])
    const withPhone = await call(people.analyst, 'get_my_profile', { fields: ['phone', 'phone'] })
    expect(withPhone.data.fields).toEqual([{ field: 'phone', tier: 'personal', value: '+55 21 90000-0000' }])
    expect(reads).toEqual([
      {
        viewer: { personId: people.analyst, roles: ['employee'] },
        personId: people.analyst,
        field: 'phone',
        purpose: 'mcp:get_my_profile',
      },
    ])
  })

  it('answers bad arguments as a tool error the model can fix', async () => {
    const { call } = setup()
    const result = await call(people.analyst, 'get_my_profile', { fields: ['shoe_size'] })
    expect(result.isError).toBe(true)
    expect(result.data.error).toBe('invalid_arguments')
  })

  it('never offers the self-declared answers to an assistant', async () => {
    const { call, reads } = setup()
    const result = await call(people.analyst, 'get_my_profile', { fields: ['self_declaration'] })
    expect(result.isError).toBe(true)
    expect(result.data.error).toBe('invalid_arguments')
    expect(reads).toEqual([])
  })

  it('runs time off through the same routes as the web, as the signed-in person', async () => {
    const { call } = setup()
    const created = await call(people.analyst, 'request_time_off', {
      kind: 'vacation',
      sellDays: false,
      startDate: '2027-01-04',
      endDate: '2027-01-08',
    })
    expect(created.isError).toBe(false)
    expect(created.data).toMatchObject({ personId: people.analyst, status: 'pending' })
    const mine = await call(people.analyst, 'get_my_time_off')
    expect(mine.data.requests).toHaveLength(1)
    const past = await call(people.analyst, 'request_time_off', {
      kind: 'day_off',
      startDate: '2020-01-06',
      endDate: '2020-01-06',
    })
    expect(past).toMatchObject({ isError: true, data: { error: 'in_the_past' } })
    const cancelled = await call(people.analyst, 'cancel_time_off_request', { requestId: created.data.id })
    expect(cancelled.data.status).toBe('cancelled')
  })

  it('sends recruiting calls to the recruiting routes with the viewer', async () => {
    const { call, recruitingCalls } = setup()
    await call(people.peopleTeam, 'request_opening', { text: 'Uma pessoa SDR júnior para janeiro' })
    await call(people.peopleTeam, 'list_applications', {
      openingId: davi.id,
      stage: 'screening',
      status: 'active',
    })
    await call(people.peopleTeam, 'list_openings', {})
    expect(recruitingCalls.map(({ method, path, body }) => ({ method, path, body }))).toEqual([
      { method: 'POST', path: '/recruiting/requests', body: { text: 'Uma pessoa SDR júnior para janeiro' } },
      {
        method: 'GET',
        path: `/recruiting/openings/${davi.id}/applications?stage=screening&status=active`,
        body: undefined,
      },
      { method: 'GET', path: '/recruiting/openings?status=open', body: undefined },
    ])
    expect(recruitingCalls[0]?.viewer).toEqual({
      personId: people.peopleTeam,
      roles: ['employee', 'people_team'],
    })
  })

  it('logs each call by person and outcome, and turns a failure into a tool error without values', async () => {
    const { call, logs } = setup()
    const missing = await call(people.peopleTeam, 'get_my_profile')
    expect(missing).toMatchObject({ isError: true, data: { error: 'not_found' } })
    expect(logs.at(-1)).toBe(`mcp tool get_my_profile by ${people.peopleTeam}: not_found`)
    const failed = await call(people.analyst, 'get_my_profile', { fields: ['salary'] })
    expect(failed).toMatchObject({ isError: true, data: { error: 'internal_error' } })
    expect(logs.join('\n')).not.toContain('1234.56')
  })
})
