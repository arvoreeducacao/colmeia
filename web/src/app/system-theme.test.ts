import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const page = readFileSync(join(import.meta.dirname, '../../index.html'), 'utf8')
const script = [...page.matchAll(/<script>([\s\S]*?)<\/script>/g)]
  .map((match) => match[1] ?? '')
  .find((code) => code.includes('prefers-color-scheme'))

function open(pathname: string, dark: boolean) {
  const heard: Record<string, () => void> = {}
  const system = {
    matches: dark,
    addEventListener: (_: string, listener: () => void) => {
      heard.change = listener
    },
  }
  const document = { documentElement: { dataset: {} as Record<string, string> } }
  new Function('matchMedia', 'location', 'document', 'addEventListener', script ?? '')(
    () => system,
    { pathname },
    document,
    (name: string, listener: () => void) => {
      heard[name] = listener
    },
  )
  return {
    theme: () => document.documentElement.dataset.theme,
    fire: (name: string) => heard[name]?.(),
    turn: (value: boolean) => {
      system.matches = value
      heard.change?.()
    },
  }
}

describe('theme of the system', () => {
  it('runs before the page paints', () => {
    expect(page.indexOf('prefers-color-scheme')).toBeGreaterThan(-1)
    expect(page.indexOf('prefers-color-scheme')).toBeLessThan(page.indexOf('</head>'))
  })

  it('opens the app in the theme of the system and follows a change', () => {
    const app = open('/decide', true)
    expect(app.theme()).toBe('dark')
    app.turn(false)
    expect(app.theme()).toBe('light')
    app.turn(true)
    expect(app.theme()).toBe('dark')
    expect(open('/decide', false).theme()).toBe('light')
  })

  it('keeps the careers pages light, with the colours of the organisation', () => {
    expect(open('/careers', true).theme()).toBe('light')
    expect(open('/careers/sdr/apply', true).theme()).toBe('light')
    expect(open('/careersx', true).theme()).toBe('dark')
  })

  it('prints on a light page and comes back', () => {
    const app = open('/me/tracks/onboarding/certificate', true)
    app.fire('beforeprint')
    expect(app.theme()).toBe('light')
    app.fire('afterprint')
    expect(app.theme()).toBe('dark')
  })
})
