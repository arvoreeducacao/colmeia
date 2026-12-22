import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createSaver, type FileStore, type SaveState } from './use-file-tabs.js'

const setup = (save: FileStore['save']) => {
  const states: SaveState[] = []
  const saver = createSaver(
    { read: async () => ({ missing: true }), save },
    { onState: (state) => states.push(state), saveMs: 700, retryMs: 3_000 },
  )
  return { saver, states }
}

describe('file saver', () => {
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())

  it('saves once after the person stops typing', async () => {
    const save = vi.fn(async () => undefined)
    const { saver, states } = setup(save)
    saver.change('a.js', '1')
    await vi.advanceTimersByTimeAsync(300)
    saver.change('a.js', '12')
    await vi.advanceTimersByTimeAsync(700)
    expect(save.mock.calls).toEqual([['a.js', '12']])
    expect(states).toEqual(['saving', 'saved'])
    expect(saver.has('a.js')).toBe(false)
  })

  it('keeps the text and tries again when a save fails', async () => {
    const save = vi.fn(async () => undefined).mockRejectedValueOnce(new Error('offline'))
    const { saver, states } = setup(save)
    saver.change('a.js', '1')
    expect(await saver.flush()).toBe(false)
    expect(saver.has('a.js')).toBe(true)
    await vi.advanceTimersByTimeAsync(3_000)
    expect(states).toEqual(['saving', 'error', 'saving', 'saved'])
    expect(saver.has('a.js')).toBe(false)
  })

  it('sends what was typed during a save before a flush ends', async () => {
    const sent: string[] = []
    let release = () => {}
    const { saver } = setup((_, text) => {
      sent.push(text)
      return sent.length === 1 ? new Promise<void>((resolve) => (release = resolve)) : Promise.resolve()
    })
    saver.change('a.js', '1')
    const first = saver.flush()
    saver.change('a.js', '12')
    const second = saver.flush()
    release()
    expect(await first).toBe(true)
    expect(await second).toBe(true)
    expect(sent).toEqual(['1', '12'])
    expect(saver.has('a.js')).toBe(false)
  })
})
