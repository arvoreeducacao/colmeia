import { describe, expect, it } from 'vitest'
import { installedServers, mcpServerView, pastedMcpServers, withoutKeys } from './mcp-servers.js'

const paste = (servers: unknown, remote = false) =>
  pastedMcpServers(JSON.stringify({ mcpServers: servers }), remote)

describe('the MCP servers a candidate brings', () => {
  it('takes the ones that install from a package registry, and never waits for a yes', () => {
    const servers = paste({
      docs: { command: 'npx', args: ['@acme/docs-mcp', '--port', '0'] },
      python: { type: 'stdio', command: 'uvx', args: ['mcp-server-time'], env: {} },
    })
    expect(servers).toEqual([
      { name: 'docs', kind: 'package', command: 'npx', args: ['-y', '@acme/docs-mcp', '--port', '0'] },
      { name: 'python', kind: 'package', command: 'uvx', args: ['mcp-server-time'] },
    ])
    expect(servers.map(mcpServerView)[1]).toEqual({
      name: 'python',
      kind: 'uvx',
      detail: 'uvx mcp-server-time',
    })
    expect(pastedMcpServers('{"docs":{"command":"npx","args":["-y","docs"]}}', false)).toHaveLength(1)
  })

  it.each<[string, unknown, string]>([
    ['another program', { a: { command: 'bash', args: ['-c', 'ls'] } }, 'mcp_command'],
    ['arguments that are no list', { a: { command: 'npx', args: 'docs' } }, 'mcp_command'],
    ['no package', { a: { command: 'npx', args: ['-y'] } }, 'mcp_no_package'],
    ['an address', { a: { type: 'http', url: 'https://mcp.example.com' } }, 'mcp_remote'],
    ['the browser of the environment', { Playwright: { command: 'npx', args: ['x'] } }, 'mcp_reserved_name'],
    ['a bad name', { 'a b': { command: 'npx', args: ['x'] } }, 'mcp_bad_name'],
    ['an env', { a: { command: 'npx', args: ['x'], env: { API_KEY: 'v' } } }, 'mcp_secret'],
    ['a key in a flag', { a: { command: 'npx', args: ['x', '--api-key=v'] } }, 'mcp_secret'],
    ['a key after a flag', { a: { command: 'npx', args: ['x', '--access-token', 'v'] } }, 'mcp_secret'],
    ['a login in an address', { a: { command: 'npx', args: ['x', 'postgres://u:p@db/x'] } }, 'mcp_secret'],
    ['nothing', {}, 'mcp_no_servers'],
    ['a server with no name', { command: 'npx', args: ['x'] }, 'mcp_no_servers'],
  ])('refuses %s', (_name, servers, code) => {
    expect(() => paste(servers)).toThrowError(expect.objectContaining({ code }))
  })

  it('takes an https address only when the team opened it, and shows the host alone', () => {
    const [server] = paste(
      {
        notes: {
          type: 'http',
          url: 'https://mcp.example.com/s/abc?key=v',
          headers: { Authorization: 'Bearer v' },
        },
      },
      true,
    )
    expect(server).toEqual({
      name: 'notes',
      kind: 'remote',
      transport: 'http',
      url: 'https://mcp.example.com/s/abc?key=v',
      headers: { authorization: 'Bearer v' },
    })
    if (!server) throw new Error('no server')
    expect(mcpServerView(server)).toEqual({ name: 'notes', kind: 'http', detail: 'mcp.example.com' })
    expect(withoutKeys([server])).toEqual([
      { name: 'notes', kind: 'remote', transport: 'http', url: 'https://mcp.example.com/', headers: {} },
    ])
    expect(installedServers([server], true)).toEqual([{ name: 'notes', kind: 'relay', transport: 'http' }])
    expect(installedServers([server], false)).toEqual([])
  })

  it('takes a server of the old event stream', () => {
    const [server] = paste({ notes: { type: 'sse', url: 'https://mcp.example.com/sse' } }, true)
    if (!server) throw new Error('no server')
    expect(mcpServerView(server).kind).toBe('sse')
    expect(installedServers([server], true)).toEqual([{ name: 'notes', kind: 'relay', transport: 'sse' }])
  })

  it.each<[string, Record<string, unknown>, string]>([
    ['plain http', { url: 'http://mcp.example.com' }, 'mcp_address'],
    ['another port', { url: 'https://mcp.example.com:8443' }, 'mcp_address'],
    ['a login in the address', { url: 'https://u:p@mcp.example.com' }, 'mcp_address'],
    ['an address by number', { url: 'https://169.254.169.254/' }, 'mcp_address'],
    ['localhost', { url: 'https://localhost/' }, 'mcp_address'],
    ['a kind that does not exist', { type: 'ws', url: 'https://mcp.example.com' }, 'mcp_kind'],
    ['a header of the relay', { url: 'https://mcp.example.com', headers: { Host: 'x' } }, 'mcp_header'],
    ['a line break', { url: 'https://mcp.example.com', headers: { a: 'x\r\nHost: y' } }, 'mcp_header'],
  ])('refuses %s in a server at an address', (_name, config, code) => {
    expect(() => paste({ a: config }, true)).toThrowError(expect.objectContaining({ code }))
  })

  it('refuses what is not JSON', () => {
    expect(() => pastedMcpServers('npx docs', false)).toThrowError(
      expect.objectContaining({ code: 'mcp_not_json' }),
    )
  })
})
