import { describe, expect, it } from 'vitest'
import type { ActionContext } from '../flows/engine.js'
import { JourneyService } from './journey.js'
import { JOURNEY_MESSAGE } from './journey-starter.js'

const person = {
  id: '00000000-0000-4000-8000-000000000001',
  name: 'Aurora Lins',
  preferredName: null,
  workEmail: 'aurora.lins@example.com',
  positionId: null,
  teamId: null,
  leaderId: null,
  status: 'onboarding',
  startDate: '2027-02-01',
  endDate: null,
}

const build = (slackFinds: boolean) => {
  const emails: { subject: string; body: string }[] = []
  const dms: string[] = []
  const journey = new JourneyService({
    engine: {} as never,
    core: { getPerson: async () => person, readField: async () => null } as never,
    hires: {
      message: async (_application: string, message: { subject: string; body: string }) => {
        emails.push(message)
      },
    } as never,
    baseUrl: 'https://colmeia.example.com',
  })
  journey.connectSlack({
    userByEmail: async (email: string) => (slackFinds ? email : null),
    direct: async (_user: string, message: { text: string }) => {
      dms.push(message.text)
      return { channel: 'D1', ts: '1' }
    },
  } as never)
  const action = journey.actions().find((candidate) => candidate.key === JOURNEY_MESSAGE)
  return { action, emails, dms }
}

const ctx = {
  request: {
    id: 'request-1',
    personId: person.id,
    subjectRef: 'application:00000000-0000-4000-8000-0000000000ff',
    anchorDate: '2027-02-01',
  },
  step: {
    key: 'journey_day_one',
    approval: 'people_team',
    output: { draft: 'Bom dia, Aurora!', sentAt: null },
    definition: { action: JOURNEY_MESSAGE, name: 'Boas-vindas do primeiro dia' },
  },
  definition: { documents: [] },
  now: new Date('2027-02-01T12:00:00Z'),
} as unknown as ActionContext

describe('a journey message to the newcomer', () => {
  it('goes by Slack when Slack finds the person', async () => {
    const { action, emails, dms } = build(true)
    const result = await action?.approved?.(ctx)
    expect(dms).toEqual(['Bom dia, Aurora!'])
    expect(emails).toEqual([])
    expect(result?.note).toBe('Aprovada. Mandada no Slack.')
  })

  it('falls back to the personal e-mail when Slack does not find the person', async () => {
    const { action, emails, dms } = build(false)
    const result = await action?.approved?.(ctx)
    expect(dms).toEqual([])
    expect(emails).toEqual([{ subject: expect.any(String), body: 'Bom dia, Aurora!' }])
    expect(result?.note).toBe('Aprovada. Mandada por e-mail.')
    expect(result?.output).toMatchObject({ sentAt: '2027-02-01T12:00:00.000Z' })
  })
})
