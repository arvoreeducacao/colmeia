import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CodingOverview } from '../api.js'
import { Landing } from './landing.js'

const overview: CodingOverview = {
  kind: 'coding',
  locale: 'pt-BR',
  firstName: 'Marina',
  openingTitle: 'Pessoa Engenheira de Software',
  expiresAt: '2027-01-15T18:00:00.000Z',
  scheduledAt: null,
  consented: true,
  challenge: { title: 'Agenda da biblioteca', brief: '', durationMinutes: 60 },
  set: {
    position: 1,
    total: 1,
    minutes: 60,
    budgetUsd: 10,
    challenges: [
      { position: 1, title: 'Agenda da biblioteca', minutes: 60, status: 'waiting', seconds: null },
    ],
  },
  available: true,
  aiOffAt: null,
  prep: { opensAt: null, howWeWork: '', sections: [], read: [], steps: [], practice: null },
  practice: null,
  installed: null,
  canPractice: false,
  attempt: null,
  workspace: null,
  messages: [],
  watching: [],
  canStart: true,
  finished: false,
}

beforeEach(() => vi.stubGlobal('window', { matchMedia: () => ({ matches: true }) }))
afterEach(() => vi.unstubAllGlobals())

const render = () =>
  renderToStaticMarkup(
    <Landing
      overview={overview}
      token="token"
      percent={0}
      brought={null}
      onPrep={() => {}}
      onSetup={() => {}}
      onStart={async () => {}}
    />,
  )

describe('coding interview landing', () => {
  it('says what the environment reaches on the internet before the person starts', () => {
    expect(render()).toContain(
      'O ambiente acessa sites e pacotes pelas portas 80 e 443. Outras conexões, como SSH, não funcionam.',
    )
  })
})
