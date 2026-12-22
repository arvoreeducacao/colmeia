import { z } from 'zod'
import { learningApi } from './api.js'

export const maxVideoBytes = 2 * 1024 * 1024 * 1024
const tries = 3

const opened = z.object({ name: z.string(), uploadId: z.string(), partBytes: z.number().int().positive() })
const part = z.object({ tag: z.string() })
const stored = z.object({ file: z.string() })

export const minutesOf = (seconds: number) => Math.min(600, Math.max(1, Math.round(seconds / 60)))

export function readVideo(file: File): Promise<number | null> {
  return new Promise((resolve) => {
    const player = document.createElement('video')
    const address = URL.createObjectURL(file)
    const end = (seconds: number | null) => {
      URL.revokeObjectURL(address)
      resolve(seconds)
    }
    player.preload = 'metadata'
    player.onloadedmetadata = () =>
      end(player.videoWidth === 0 ? null : Number.isFinite(player.duration) ? player.duration : 60)
    player.onerror = () => end(null)
    player.src = address
  })
}

export async function sendVideo(
  file: Blob,
  signal: AbortSignal,
  onShare: (share: number) => void,
  fetcher: typeof fetch = fetch,
): Promise<string> {
  const base = `${learningApi}/uploads`
  const ask = async <Schema extends z.ZodType>(
    path: string,
    schema: Schema,
    init: RequestInit,
  ): Promise<z.infer<Schema>> => {
    const response = await fetcher(`${base}${path}`, { credentials: 'same-origin', ...init })
    if (!response.ok) throw new Error(`the upload answered ${response.status}`)
    return schema.parse(await response.json())
  }
  const post = (body: unknown): RequestInit => ({
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  const webm = file.type === 'video/webm'
  const { name, uploadId, partBytes } = await ask('', opened, {
    ...post({ type: webm ? 'video/webm' : 'video/mp4', size: file.size }),
    signal,
  })
  const sendPart = async (number: number): Promise<string> => {
    const from = (number - 1) * partBytes
    const init: RequestInit = {
      method: 'PUT',
      headers: { 'content-type': 'application/octet-stream' },
      body: file.slice(from, from + partBytes),
      signal,
    }
    for (let turn = 1; ; turn += 1) {
      try {
        return (await ask(`/${name}/parts/${number}?upload=${encodeURIComponent(uploadId)}`, part, init)).tag
      } catch (error) {
        if (signal.aborted || turn === tries) throw error
      }
    }
  }
  try {
    const parts: { number: number; tag: string }[] = []
    const total = Math.ceil(file.size / partBytes)
    for (let number = 1; number <= total; number += 1) {
      parts.push({ number, tag: await sendPart(number) })
      onShare(number / total)
    }
    return (await ask(`/${name}/finish`, stored, { ...post({ uploadId, parts }), signal })).file
  } catch (error) {
    await ask(`/${name}/cancel`, z.unknown(), post({ uploadId })).catch(() => undefined)
    throw error
  }
}
