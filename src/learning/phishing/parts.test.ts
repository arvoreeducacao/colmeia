import { describe, expect, it, vi } from 'vitest'
import { loadPhishingConfig } from './config.js'
import { funnelOf } from './model.js'
import { addMonths, planProblem, resolvePlan, roundDays } from './plan.js'
import {
  contentViolation,
  escapeHtml,
  lookalikeDomain,
  renderScenario,
  scenarioByKey,
  scenarios,
} from './scenarios.js'
import { businessMoment, isBusinessHour, isSendHour, momentWithin } from './schedule.js'
import { cloudflareProvider, logProvider, maskEmail } from './send-provider.js'

const email = {
  to: 'ana.prado@example.com',
  fromAddress: 'financeiro@example-pagamentos.net',
  fromName: 'Financeiro',
  subject: 'Boleto',
  html: '<p>x</p>',
  text: 'x',
}

describe('phishing scenarios', () => {
  it('builds the look-alike domain from the company domain', () => {
    const billing = scenarioByKey('billing-overdue')
    if (!billing) throw new Error('missing scenario')
    expect(lookalikeDomain(billing, 'acme.com.br')).toBe('acme-pagamentos.net')
  })

  it('renders the same e-mail for the same seed, escaped, with the link and no forbidden theme', () => {
    for (const scenario of scenarios) {
      const options = {
        personName: 'Ana <b>Prado',
        orgDomain: 'example.com',
        link: 'https://x.test/p/abc',
        seed: 's1',
      }
      const first = renderScenario(scenario, options)
      expect(renderScenario(scenario, options)).toEqual(first)
      expect(first.html).toContain('Ana &lt;b&gt;Prado'.split(' ')[0])
      expect(first.html).not.toContain('<b>Prado')
      expect(first.html).toContain('href="https://x.test/p/abc"')
      expect(first.text).toContain('https://x.test/p/abc')
      expect(contentViolation(`${first.subject} ${first.text}`)).toBeNull()
    }
  })

  it('flags forbidden themes and escapes html', () => {
    expect(contentViolation('Seu HOLERITE chegou')).toBe('holerite')
    expect(contentViolation('Reunião às 10h')).toBeNull()
    expect(escapeHtml(`<a href="x">'&'</a>`)).toBe('&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;')
  })
})

describe('phishing schedule', () => {
  it('always picks a future weekday moment in business hours', () => {
    const from = new Date('2026-12-18T20:00:00.000Z')
    let seed = 0
    for (let run = 0; run < 50; run += 1) {
      const moment = businessMoment(from, 10, () => {
        seed = (seed * 9301 + 49297) % 233280
        return seed / 233280
      })
      expect(moment.getTime()).toBeGreaterThan(from.getTime())
      expect(isBusinessHour(moment)).toBe(true)
    }
    expect(isBusinessHour(new Date('2026-12-19T15:00:00.000Z'))).toBe(false)
    expect(isBusinessHour(new Date('2026-12-18T23:00:00.000Z'))).toBe(false)
  })

  it('falls back to the next weekday when the window has no business moment left', () => {
    const friday = new Date('2026-12-18T20:00:00.000Z')
    const moment = businessMoment(friday, 1, () => 0)
    expect(isBusinessHour(moment)).toBe(true)
    expect(moment.getTime()).toBeGreaterThan(friday.getTime())
  })
})

describe('phishing plan', () => {
  it('keeps every moment inside the chosen days and hours', () => {
    const window = { sendDays: [0, 6], startHour: 20, endHour: 22 }
    const from = new Date('2026-12-15T15:00:00.000Z')
    let seed = 7
    for (let run = 0; run < 50; run += 1) {
      const moment = momentWithin(from, 14, window, () => {
        seed = (seed * 9301 + 49297) % 233280
        return seed / 233280
      })
      expect(isSendHour(moment, window)).toBe(true)
      expect(moment.getTime()).toBeGreaterThan(from.getTime())
    }
  })

  it('sorts the send days, measures a round and spots a plan that cannot run', () => {
    expect(resolvePlan({ sendDays: [5, 1, 1] }).sendDays).toEqual([1, 5])
    expect(roundDays(resolvePlan({ emailsPerPerson: 3, gapDays: 10, windowDays: 5 }))).toBe(25)
    expect(planProblem(resolvePlan({ startHour: 10, endHour: 9 }))).toBe('hours')
    expect(planProblem(resolvePlan({ emailsPerPerson: 2, gapDays: 30, everyMonths: 1 }))).toBe('overlap')
    expect(planProblem(resolvePlan({ emailsPerPerson: 2, gapDays: 30, everyMonths: 3 }))).toBeNull()
    expect(addMonths(new Date('2026-12-15T15:00:00.000Z'), 3).toISOString()).toBe('2027-03-15T15:00:00.000Z')
  })
})

describe('phishing funnel and config', () => {
  it('counts distinct sends per step and leaves canceled sends out', () => {
    const send = (id: string, state: 'sent' | 'canceled' | 'scheduled') => ({
      id,
      campaignId: 'c',
      personId: id,
      kind: 'bait' as const,
      stepId: null,
      round: null,
      scenarioKey: 'billing-overdue',
      token: id,
      scheduledFor: '2026-12-16T12:00:00.000Z',
      state,
      sentAt: null,
      test: false,
    })
    const funnel = funnelOf(
      [
        ...['a', 'b', 'e', 'f', 'g'].map((id) => send(id, 'sent')),
        send('c', 'canceled'),
        send('d', 'scheduled'),
      ],
      [
        { sendId: 'a', kind: 'clicked', at: '' },
        { sendId: 'a', kind: 'clicked', at: '' },
        { sendId: 'b', kind: 'reported', at: '' },
        { sendId: 'z', kind: 'clicked', at: '' },
      ],
    )
    expect(funnel).toEqual({ planned: 6, sent: 5, clicked: 1, submitted: 0, reported: 1 })
  })

  it('keeps sending off and logs by default, and reads the lists in lower case', () => {
    const empty = loadPhishingConfig({})
    expect(empty).toMatchObject({ sendingEnabled: false, provider: 'log', senderDomains: [], allowlist: [] })
    const set = loadPhishingConfig({
      PHISHING_SENDING_ENABLED: 'true',
      PHISHING_EMAIL_PROVIDER: 'cloudflare',
      PHISHING_SENDER_DOMAINS: 'A-pagamentos.net, b-conta.net',
      PHISHING_SEND_ALLOWLIST: 'Me@Example.com',
      BASE_URL: 'https://app.example.com',
    })
    expect(set).toMatchObject({
      sendingEnabled: true,
      provider: 'cloudflare',
      senderDomains: ['a-pagamentos.net', 'b-conta.net'],
      allowlist: ['me@example.com'],
      publicUrl: 'https://app.example.com',
      appUrl: 'https://app.example.com',
    })
  })
})

describe('phishing send providers', () => {
  it('masks addresses', () => {
    expect(maskEmail('ana.prado@example.com')).toBe('an*******@example.com')
    expect(maskEmail('nope')).toBe('***')
  })

  it('only logs a masked line in dry run', async () => {
    const lines: string[] = []
    expect(await logProvider((line) => lines.push(line)).send(email)).toEqual({
      delivered: false,
      dryRun: true,
    })
    expect(lines[0]).toContain('an*******@example.com')
    expect(lines[0]).not.toContain('ana.prado@')
  })

  it('posts to the Cloudflare sending API and throws on a refusal', async () => {
    const call = vi.fn(async () => new Response(JSON.stringify({ success: true }), { status: 200 }))
    const provider = cloudflareProvider({ accountId: 'acc', token: 'tok', fetch: call })
    expect(await provider.send(email)).toEqual({ delivered: true, dryRun: false })
    expect(call).toHaveBeenCalledWith(
      'https://api.cloudflare.com/client/v4/accounts/acc/email/sending/send',
      expect.objectContaining({ method: 'POST' }),
    )
    const refused = cloudflareProvider({
      accountId: 'acc',
      token: 'tok',
      fetch: async () =>
        new Response(JSON.stringify({ success: false, errors: [{ message: 'domain not verified' }] }), {
          status: 400,
        }),
    })
    await expect(refused.send(email)).rejects.toThrow('400: domain not verified')
  })
})
