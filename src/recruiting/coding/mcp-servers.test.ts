import { describe, expect, it } from 'vitest'
import { mcpServerView, pastedMcpServers } from './mcp-servers.js'

const paste = (servers: unknown) => pastedMcpServers(JSON.stringify({ mcpServers: servers }))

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
    expect(servers.map(mcpServerView)[1]).toEqual({ name: 'python', detail: 'uvx mcp-server-time' })
    expect(pastedMcpServers('{"docs":{"command":"npx","args":["-y","docs"]}}')).toHaveLength(1)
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

  it('refuses what is not JSON', () => {
    expect(() => pastedMcpServers('npx docs')).toThrowError(expect.objectContaining({ code: 'mcp_not_json' }))
  })
})
