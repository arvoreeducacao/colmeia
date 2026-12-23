import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { renderSignedIn } from '../../app/test-render.js'
import { fixtureSession } from '../../session/fixture-session.js'
import type { Session } from '../../session/session.js'
import { buildNav, navItems } from '../../shell/nav.js'
import { feature as timeFeature } from '../time/feature.js'
import { feature } from './feature.js'
import { exampleReviewsToSign, exampleSelfReviews } from './performance-example.js'
import { SelfReviewNoticeView, selfReviewNoticeText } from './self-review-notice.js'
import { pendingSelfReviews } from './self-review-pending.js'

const member: Session = { person: fixtureSession.person, roles: ['employee'] }
const [open] = exampleSelfReviews() as [ReturnType<typeof exampleSelfReviews>[number]]

const render = (pending: ReturnType<typeof pendingSelfReviews>) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <SelfReviewNoticeView pending={pending} />
    </MemoryRouter>,
  )

describe('pending self review notice', () => {
  it('counts only a self review waiting for the signature in an open cycle', () => {
    const signed = { ...open, id: 'signed', status: 'signed' as const }
    const closed = { ...open, id: 'closed', cycle: { ...open.cycle, status: 'closed' as const } }
    expect(pendingSelfReviews([signed, closed])).toEqual([])
    expect(pendingSelfReviews([signed, closed, open])).toEqual([open])
  })

  it('puts the earliest deadline first', () => {
    const later = { ...open, id: 'later', cycle: { ...open.cycle, signBy: '2027-01-30' } }
    expect(pendingSelfReviews([later, open]).map((review) => review.id)).toEqual([open.id, 'later'])
  })

  it('names the cycle and the deadline and links to the self review', () => {
    const html = render([open])
    expect(html).toContain('Falta a sua autoavaliação em Avaliação do 2º semestre. O prazo é 20 de dez.')
    expect(html).toContain('href="/me/reviews"')
    expect(html).toContain('Fazer a autoavaliação')
    expect(html).toContain('role="status"')
  })

  it('counts them when there is more than one cycle waiting', () => {
    expect(selfReviewNoticeText([open, { ...open, id: 'other' }])).toBe('Faltam 2 autoavaliações suas.')
    expect(selfReviewNoticeText([])).toBe('')
  })

  it('says nothing when nothing waits', () => {
    expect(render([])).toBe('')
  })

  it('has a badge on Minhas avaliações like the other pending items', () => {
    const entry = navItems(buildNav([feature], member)).find((item) => item.slot === 'my_reviews')
    expect(entry?.useBadge).toBeTypeOf('function')
  })

  it('has a badge on the team reviews for the leader, read from the same loader as Meu time', () => {
    const leader: Session = { ...member, leads: true }
    const entry = navItems(buildNav([feature], leader)).find((item) => item.slot === 'team_reviews')
    expect(entry?.useBadge).toBeTypeOf('function')
    expect(exampleReviewsToSign().every(({ row }) => row.status === 'to_sign')).toBe(true)
  })

  it('registers the notice for the first screen of the person', () => {
    expect(feature.homeNotice).toBeTypeOf('function')
  })

  it('stays out of the screens that are not the first one', () => {
    const features = [timeFeature, { ...feature, homeNotice: () => <p>Aviso de teste</p> }]
    const punches: Session = { ...member, clock: true }
    expect(renderSignedIn('/me/time-clock', punches, features)).toContain('Aviso de teste')
    expect(renderSignedIn('/me/reviews', punches, features)).not.toContain('Aviso de teste')
    expect(renderSignedIn('/me/time-off', punches, features)).not.toContain('Aviso de teste')
  })
})
