import { createHash, randomBytes } from 'node:crypto'
import type { Hono } from 'hono'

export const pkcePair = () => {
  const verifier = randomBytes(32).toString('base64url')
  return { verifier, challenge: createHash('sha256').update(verifier).digest('base64url') }
}

const decodeEntities = (value: string) =>
  value.replace(/&#(\d+);/g, (_match, code) => String.fromCharCode(Number(code)))

export function hiddenFields(html: string): Record<string, string> {
  return Object.fromEntries(
    [...html.matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)">/g)].map((match) => [
      decodeEntities(match[1] as string),
      decodeEntities(match[2] as string),
    ]),
  )
}

export async function registerClient(app: Hono, redirectUri: string, name = 'Claude Code'): Promise<string> {
  const response = await app.request('/oauth/register', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ client_name: name, redirect_uris: [redirectUri] }),
  })
  return ((await response.json()) as { client_id: string }).client_id
}

export function authorizeQuery(input: {
  clientId: string
  redirectUri: string
  challenge: string
  resource?: string
  extra?: Record<string, string>
}): string {
  return new URLSearchParams({
    response_type: 'code',
    client_id: input.clientId,
    redirect_uri: input.redirectUri,
    code_challenge: input.challenge,
    code_challenge_method: 'S256',
    state: 'state-1',
    ...(input.resource ? { resource: input.resource } : {}),
    ...input.extra,
  }).toString()
}

export async function approve(
  app: Hono,
  query: string,
  cookie: string,
  decision = 'allow',
): Promise<Response> {
  const page = await app.request(`/oauth/authorize?${query}`, { headers: { cookie } })
  const fields = hiddenFields(await page.text())
  return app.request('/oauth/authorize', {
    method: 'POST',
    headers: { cookie, 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ ...fields, decision }).toString(),
  })
}

export async function exchange(app: Hono, params: Record<string, string>): Promise<Response> {
  return app.request('/oauth/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params).toString(),
  })
}
