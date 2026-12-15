import type { Clue, Span } from '../content.js'

export function s(text: string, clue?: number, zone?: string): Span {
  return { text, clue, zone }
}

export function z(zone: string, text: string, clue?: number): Span {
  return { text, clue, zone }
}

export function danger(n: number, text: string): Clue {
  return { n, text, tone: 'danger' }
}

export function safe(n: number, text: string): Clue {
  return { n, text, tone: 'safe' }
}
