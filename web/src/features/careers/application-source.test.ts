import { describe, expect, it } from 'vitest'
import { applicationSource, sharePagePath } from './application-source.js'

const memory = () => {
  const values = new Map<string, string>()
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
  }
}

describe('origin of an application', () => {
  it('keeps the origin of the link while the person reads the opening and applies', () => {
    const store = memory()
    expect(sharePagePath('sdr-junior', 'linkedin')).toBe('/careers/sdr-junior?from=linkedin')
    expect(applicationSource('sdr-junior', '?from=linkedin', store)).toBe('linkedin')
    expect(applicationSource('sdr-junior', '', store)).toBe('linkedin')
    expect(applicationSource('designer', '', store)).toBe('careers_page')
  })

  it('takes the last link the person opened', () => {
    const store = memory()
    applicationSource('sdr-junior', '?from=linkedin', store)
    applicationSource('sdr-junior', '?from=whatsapp', store)
    expect(applicationSource('sdr-junior', '', store)).toBe('whatsapp')
  })

  it('ignores an origin it does not know and works without storage', () => {
    expect(applicationSource('sdr-junior', '?from=<script>', memory())).toBe('careers_page')
    expect(applicationSource('sdr-junior', '?from=indeed', null)).toBe('indeed')
    const blocked = {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {
        throw new Error('blocked')
      },
    }
    expect(applicationSource('sdr-junior', '?from=indeed', blocked)).toBe('indeed')
    expect(applicationSource('sdr-junior', '', blocked)).toBe('careers_page')
  })
})
