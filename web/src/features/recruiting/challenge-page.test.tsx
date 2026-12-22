import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { createMockRecruitingClient } from './api/mock.js'
import type { FullChallenge } from './api/schemas.js'
import { areasOf, averageLabel } from './challenge-list.js'
import { ChallengeView, filesOf, settingsOf } from './challenge-page.js'
import { planOfChallenge } from './coding-invite-page.js'
import { messages } from './messages.js'

const client = createMockRecruitingClient()
const [listed] = await client.listChallenges('active')
const full = await client.getChallenge(listed?.id ?? '')
const challenge = (change: Partial<FullChallenge> = {}): FullChallenge => ({
  ...full,
  starterFiles: [{ path: 'src/stock.js', content: 'starter' }],
  hiddenFiles: [{ path: '.colmeia-checks/stock.test.js', content: 'hidden' }],
  referenceFiles: [{ path: 'src/stock.js', content: 'answer' }],
  ...change,
})
const page = messages.challenges.page
const view = (change: Partial<FullChallenge> = {}) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <ChallengeView
        challenge={challenge(change)}
        client={client}
        onChange={() => undefined}
        onReload={async () => undefined}
        onArchived={() => undefined}
      />
    </MemoryRouter>,
  )
const form = {
  title: ' Estoque ',
  area: ' ',
  level: 'none',
  kind: 'code',
  minutes: '60',
  budget: '2,5',
  model: 'anthropic/claude-sonnet-5.5',
  visibleCommand: '',
  checks: [{ key: 'a', name: 'Um', command: 'true' }],
} as const

describe('the page of a challenge', () => {
  it('says who sees each file and keeps the two with the same path apart', () => {
    expect(filesOf(challenge()).map((file) => [file.role, file.path])).toEqual([
      ['starter', 'src/stock.js'],
      ['hidden', '.colmeia-checks/stock.test.js'],
      ['reference', 'src/stock.js'],
    ])
    const html = view()
    for (const role of Object.values(page.roles)) expect(html).toContain(role)
    expect(html).toContain('3 arquivos')
  })

  it('locks the hidden tests of a published challenge and offers the invitation', () => {
    const html = view({ status: 'active' })
    expect(html).toContain(page.checksLocked)
    expect(html).toContain(page.unpublish)
    expect(html).toContain(`/assessments/coding/invite?challenge=${full.id}`)
    expect(view({ status: 'draft' })).toContain(page.checksHint)
  })

  it('publishes a draft that passed, even with a warning', () => {
    const report = (ok: boolean) => ({
      items: [
        { key: 'starter_fails' as const, ok, detail: '' },
        { key: 'no_loose_answers' as const, ok: false, detail: 'solution.py' },
      ],
      checkedAt: '2026-12-22T12:00:00.000Z',
    })
    const publish = `>${page.publish}</button>`
    expect(view({ status: 'draft', checkReport: report(true) })).toContain(publish)
    expect(view({ status: 'draft', checkReport: report(false) })).not.toContain(publish)
  })

  it('reads the settings and refuses what is out of range', () => {
    const read = (change: object) => settingsOf({ ...form, checks: [...form.checks], ...change })
    expect(read({})).toMatchObject({ title: 'Estoque', area: null, level: null, budgetUsd: 2.5 })
    for (const change of [{ title: ' ' }, { minutes: '4' }, { minutes: 'x' }, { budget: '101' }])
      expect(read(change)).toBeNull()
    expect(read({ checks: [{ key: 'a', name: '', command: 'true' }] })).toBeNull()
  })

  it('lists the areas once and rounds the average', () => {
    expect(areasOf([challenge({ area: 'Dados' }), challenge({ area: 'Dados' }), challenge()])).toEqual([
      'Dados',
    ])
    expect(averageLabel({ attempts: 3, averagePassed: 0.666 })).toBe('67%')
  })

  it('starts an invitation from the challenge', () => {
    expect(planOfChallenge(challenge())).toMatchObject({
      challengeIds: [full.id],
      minutes: full.durationMinutes,
    })
  })
})
