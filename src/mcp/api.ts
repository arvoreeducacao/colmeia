import type { Hono } from 'hono'
import { type AuthEnv, onBehalfOf } from '../auth/middleware.js'
import type { Viewer } from '../core/types.js'
import type { ApiAnswer } from './tools.js'

export type InProcessApi = (
  viewer: Viewer,
  method: 'GET' | 'POST',
  path: string,
  body?: unknown,
) => Promise<ApiAnswer>

export function inProcessApi(api: Hono<AuthEnv>): InProcessApi {
  return async (viewer, method, path, body) => {
    const init: RequestInit =
      body === undefined
        ? { method }
        : { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }
    const response = await api.request(path, init, onBehalfOf(viewer))
    const text = await response.text()
    let parsed: unknown = null
    try {
      parsed = text ? JSON.parse(text) : null
    } catch {
      parsed = text
    }
    return { status: response.status, body: parsed }
  }
}
