import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { createAgentClient, replyLimits } from './agent.js'

const small = Object.fromEntries(Object.keys(replyLimits).map((key) => [key, 1_000])) as typeof replyLimits

describe('the replies of the sandbox agent', () => {
  const servers: http.Server[] = []

  const serve = async (handler: http.RequestListener) => {
    const server = http.createServer(handler)
    servers.push(server)
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    return `127.0.0.1:${(server.address() as AddressInfo).port}`
  }

  afterEach(async () => {
    for (const server of servers.splice(0)) {
      server.closeAllConnections()
      await new Promise((resolve) => server.close(resolve))
    }
  })

  const reads = (agent: ReturnType<typeof createAgentClient>) => [
    agent.files(),
    agent.readFile('a.txt'),
    agent.readFile('a.txt', true),
    agent.browser(),
    agent.terminals(),
    agent.recording(),
    agent.exec('true', 1_000),
    agent.exportWorkspace().then((body) => new Response(body).arrayBuffer()),
  ]

  it('stay inside the sandbox address', async () => {
    let elsewhere = 0
    const other = await serve((_req, res) => {
      elsewhere++
      res.end('{}')
    })
    const host = await serve((_req, res) => {
      res.writeHead(302, { location: `http://${other}/` })
      res.end()
    })
    const refused: unknown[] = []
    const agent = createAgentClient(host, 'token', fetch, replyLimits, 's1', (refusal) =>
      refused.push(refusal),
    )
    await Promise.allSettled(reads(agent)).then((results) => {
      expect(elsewhere).toBe(0)
      for (const result of results)
        expect(result).toMatchObject({ status: 'rejected', reason: { status: 302 } })
    })
    expect(await agent.health()).toBe(false)
    expect(refused).toHaveLength(9)
    expect(refused[0]).toEqual({ kind: 'redirect', step: '/files', scope: 's1' })
    expect(JSON.stringify(refused)).not.toContain('a.txt')
  })

  it('stop at the limit of each kind', async () => {
    const host = await serve((_req, res) => {
      res.write(`"${'x'.repeat(2_000)}`)
      res.end('"')
    })
    const refused: { kind: string }[] = []
    const agent = createAgentClient(host, 'token', fetch, small, 's1', (refusal) => refused.push(refusal))
    for (const result of await Promise.allSettled(reads(agent)))
      expect(result).toMatchObject({
        status: 'rejected',
        reason: { message: 'sandbox agent sent too much' },
      })
    expect(refused.map((refusal) => refusal.kind)).toEqual(Array(8).fill('too_large'))
  })

  it('come whole under the limit', async () => {
    const host = await serve((req, res) => {
      if (req.url?.startsWith('/file?')) return res.end('content')
      if (req.url === '/exec') return res.end(JSON.stringify({ exitCode: 0, output: 'ok', timedOut: false }))
      res.end('packed')
    })
    const agent = createAgentClient(host, 'token', fetch, small)
    const file = await agent.readFile('a.txt', true)
    expect(new TextDecoder().decode(file?.bytes ?? undefined)).toBe('content')
    expect((await agent.exec('true', 1_000)).output).toBe('ok')
    expect(await new Response(await agent.exportWorkspace()).text()).toBe('packed')
  })
})
