import { describe, expect, it } from 'vitest'
import { trackSchema } from '../content.js'
import { publicLesson } from '../model.js'
import { orgFrom, securityTrack } from './index.js'

describe('security curriculum', () => {
  const org = orgFrom({ name: 'Acme', domain: 'acme.com.br', reportEmail: 'seguranca@acme.com.br' })
  const track = securityTrack(org)

  it('builds the five units of the security trail from the organization settings', () => {
    expect(trackSchema.safeParse(track).success).toBe(true)
    expect(track.units.map((unit) => [unit.id, unit.framing, unit.lessons.length])).toEqual([
      ['email', 'scam', 6],
      ['whatsapp', 'scam', 5],
      ['account', 'scam', 5],
      ['data', 'privacy', 6],
      ['incident', 'privacy', 6],
    ])
    const lessons = track.units.flatMap((unit) => unit.lessons)
    expect(lessons.filter((lesson) => lesson.kind === 'trophy')).toHaveLength(5)
    for (const lesson of lessons)
      expect(lesson.id).toMatch(/^(email|whatsapp|account|data|incident)-[a-z0-9-]+$/)
    const text = JSON.stringify(track)
    expect(text).toContain('@acme.com.br')
    expect(text).toContain('seguranca@acme.com.br')
    expect(text).toContain(org.lookalike.typo())
    expect(text).not.toContain('Bait')
  })

  it('falls back to a neutral organization and works without contact addresses', () => {
    const neutral = securityTrack(orgFrom())
    expect(trackSchema.safeParse(neutral).success).toBe(true)
    expect(JSON.stringify(neutral)).toContain('@example.com')
    expect(orgFrom({ domain: 'acme.com.br' }).lookalike.typo()).toBe('acrne.com.br')
  })

  it('never shows the answers before the person answers', () => {
    for (const lesson of track.units.flatMap((unit) => unit.lessons)) {
      const shown = JSON.stringify(publicLesson(lesson))
      expect(shown).not.toContain('"answer"')
      expect(shown).not.toContain('"scam"')
      expect(shown).not.toContain('"clue"')
    }
  })
})
