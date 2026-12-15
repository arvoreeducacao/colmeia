import { describe, expect, it } from 'vitest'
import { mineExample } from './example-data.js'
import { audienceLabel, focusUnit, nodeOffset, pathSteps, pickTrack, progressPercent } from './track-view.js'

describe('track view', () => {
  it('names the audience of a track', () => {
    expect(audienceLabel({ audience: 'everyone', people: 142, required: true })).toBe(
      '142 pessoas · obrigatória',
    )
    expect(audienceLabel({ audience: 'positions', people: 1, required: false })).toBe('1 pessoa')
    expect(audienceLabel({ audience: 'leaders', people: 12, required: false })).toBe('12 lideranças')
    expect(audienceLabel({ audience: 'teams', people: 0, required: false })).toBe('ninguém')
  })

  it('opens the asked track, else the current one, else the first open one', () => {
    expect(pickTrack(mineExample, 'security')?.id).toBe('security')
    expect(pickTrack(mineExample, 'missing')?.id).toBe('leading-conversations')
    expect(pickTrack({ ...mineExample, current: null }, null)?.id).toBe('leading-conversations')
    expect(pickTrack({ ...mineExample, tracks: [] }, null)).toBeUndefined()
  })

  it('lays the path out in a zigzag with the units between lessons and the trophy at the end', () => {
    const track = mineExample.tracks[0]
    const steps = pathSteps(track)
    expect(steps.map((step) => step.kind)).toEqual([
      'lesson',
      'lesson',
      'unit',
      'lesson',
      'lesson',
      'lesson',
      'lesson',
      'trophy',
    ])
    expect(steps[3]).toMatchObject({ kind: 'lesson', offset: 90 })
    expect(steps[7]).toEqual({ kind: 'trophy', offset: -90, reached: false })
    expect(nodeOffset(8)).toBe(0)
    expect(focusUnit(track)).toMatchObject({ number: 2, unit: { id: 'feedback' } })
    expect(focusUnit(mineExample.tracks[1])).toMatchObject({ number: 3, unit: { id: 'student-data' } })
    expect(progressPercent(track)).toBe(50)
    expect(progressPercent({ done: 0, total: 0 })).toBe(0)
  })
})
