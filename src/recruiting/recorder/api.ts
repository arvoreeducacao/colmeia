import { Readable } from 'node:stream'
import { Hono } from 'hono'
import type { AuthEnv } from '../../auth/middleware.js'
import type { PlainRange } from '../../security/file-cipher.js'
import { handleError } from '../api.js'
import { RecruitingError } from '../context.js'
import type { InterviewRecorder } from './service.js'

export function parseRange(header: string | undefined, size: number): PlainRange | null | 'invalid' {
  if (!header) return null
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim())
  if (!match || size === 0) return 'invalid'
  const [, from, to] = match
  if (!from && !to) return 'invalid'
  if (!from) {
    const suffix = Number(to)
    if (suffix === 0) return 'invalid'
    return { start: Math.max(0, size - suffix), end: size - 1 }
  }
  const start = Number(from)
  const end = to ? Math.min(Number(to), size - 1) : size - 1
  if (start > end || start >= size) return 'invalid'
  return { start, end }
}

export function createInterviewRecordingRoutes(recorder: InterviewRecorder | null): Hono<AuthEnv> {
  const api = new Hono<AuthEnv>()
  api.onError((error, c) => {
    const handled = handleError(error)
    return c.json(handled.body, handled.status)
  })
  const require = () => {
    if (!recorder) throw new RecruitingError('not_found', 'the interview recorder is off')
    return recorder
  }

  api.get('/:id/transcript', async (c) => {
    const lines = await require().transcript(c.get('viewer'), c.req.param('id'))
    return c.json({ lines }, 200, { 'cache-control': 'no-store' })
  })

  api.get('/:id/recording', async (c) => {
    const service = require()
    const viewer = c.get('viewer')
    const id = c.req.param('id')
    const size = await service.recordingSize(viewer, id)
    const range = parseRange(c.req.header('range'), size)
    if (range === 'invalid') return c.body(null, 416, { 'content-range': `bytes */${size}` })
    const media = await service.media(viewer, id, range)
    const headers: Record<string, string> = {
      'content-type': 'video/mp4',
      'accept-ranges': 'bytes',
      'cache-control': 'no-store',
      'content-length': String(range ? range.end - range.start + 1 : media.size),
    }
    if (range) headers['content-range'] = `bytes ${range.start}-${range.end}/${media.size}`
    return new Response(Readable.toWeb(media.stream) as ReadableStream, {
      status: range ? 206 : 200,
      headers,
    })
  })

  return api
}
