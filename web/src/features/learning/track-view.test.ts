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
    expect(pickTrack(mineExample, 'leading-conversations')?.id).toBe('leading-conversations')
    expect(pickTrack(mineExample, 'missing')?.id).toBe('security')
    const security = mineExample.tracks[0]
    const leading = mineExample.tracks[1]
    expect(
      pickTrack({ ...mineExample, current: null, tracks: [{ ...security, completed: true }, leading] }, null)
        ?.id,
    ).toBe('leading-conversations')
    expect(pickTrack({ ...mineExample, tracks: [] }, null)).toBeUndefined()
  })

  it('lays the path out in a zigzag with the units between lessons and the trophy at the end', () => {
    const leading = mineExample.tracks[1]
    expect(pathSteps(leading).map((step) => step.kind)).toEqual(['lesson', 'lesson', 'trophy'])
    expect(pathSteps(leading)[2]).toEqual({ kind: 'trophy', offset: 90, reached: false })
    const security = mineExample.tracks[0]
    const steps = pathSteps(security)
    expect(steps).toHaveLength(28 + 4 + 1)
    expect(steps[6]).toMatchObject({ kind: 'unit', number: 2, unit: { id: 'whatsapp' } })
    expect(steps[7]).toMatchObject({ kind: 'lesson', offset: -90 })
    expect(nodeOffset(8)).toBe(0)
    expect(focusUnit(security)).toMatchObject({ number: 1, unit: { id: 'email' } })
    expect(
      focusUnit({ ...security, units: security.units.map((unit) => ({ ...unit, lessons: [] })) }),
    ).toMatchObject({
      number: 5,
    })
    expect(progressPercent(leading)).toBe(50)
    expect(progressPercent({ done: 0, total: 0 })).toBe(0)
  })
})
