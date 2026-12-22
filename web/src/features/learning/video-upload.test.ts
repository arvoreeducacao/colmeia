import { describe, expect, it, vi } from 'vitest'
import { minutesOf, sendVideo } from './video-upload-api.js'

const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

function server(failures: number) {
  let left = failures
  const calls: string[] = []
  const fetcher = vi.fn(async (path: string | URL | Request, init?: RequestInit) => {
    const place = String(path).replace('/api/learning/uploads', '')
    calls.push(`${init?.method} ${place}`)
    if (place === '') return answer({ name: 'a.mp4', uploadId: 'u/1', partBytes: 4 }, 201)
    if (place.includes('/parts/2') && left > 0) {
      left -= 1
      return answer({ error: 'failed' }, 500)
    }
    if (place.includes('/parts/'))
      return answer({ tag: `t${init?.body instanceof Blob ? init.body.size : 0}` })
    if (place.endsWith('/finish')) return answer({ file: `stored ${init?.body}` })
    return answer({ ok: true })
  })
  return { calls, fetcher: fetcher as unknown as typeof fetch }
}

const video = new Blob(['0123456789'], { type: 'video/mp4' })

describe('sending a video', () => {
  it('sends it in parts, tries a part again and tells how much went', async () => {
    const { calls, fetcher } = server(2)
    const shares: number[] = []
    const file = await sendVideo(
      video,
      new AbortController().signal,
      (share) => void shares.push(share),
      fetcher,
    )
    expect(file).toContain('{"number":3,"tag":"t2"}')
    expect(calls.filter((call) => call === 'PUT /a.mp4/parts/2?upload=u%2F1')).toHaveLength(3)
    expect(shares.at(-1)).toBe(1)
  })

  it('gives the upload up when a part keeps failing', async () => {
    const { calls, fetcher } = server(3)
    await expect(sendVideo(video, new AbortController().signal, () => {}, fetcher)).rejects.toThrow()
    expect(calls.at(-1)).toBe('POST /a.mp4/cancel')
  })

  it('rounds the length to whole minutes', () => {
    expect([10, 89, 91, 60_000].map(minutesOf)).toEqual([1, 1, 2, 600])
  })
})
