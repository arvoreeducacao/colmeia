import { describe, expect, it } from 'vitest'
import type { ActionContext } from '../flows/engine.js'
import { emailDocuments, emailNames } from './email-starter.js'
import { fillTemplate, JourneyService, slackSignupUrlOf } from './journey.js'
import { JOURNEY_EMAIL } from './journey-starter.js'

const person = {
  id: '00000000-0000-4000-8000-000000000001',
  name: 'Aurora Lins',
  preferredName: null,
  workEmail: 'aurora.lins@example.com',
  positionId: null,
  teamId: null,
  leaderId: null,
  status: 'candidate_hired',
  startDate: '2027-02-01',
  endDate: null,
}

const workEmail = emailDocuments('clt').find((document) => document.title === emailNames.workEmail)

const run = async (slackSignupUrl: string | null, body = 'Entre no Slack: {slack_cadastro}') => {
  const journey = new JourneyService({
    engine: {} as never,
    core: { getPerson: async () => person, readField: async () => null } as never,
    baseUrl: 'https://colmeia.example.com',
    slackSignupUrl,
  })
  const action = journey.actions().find((candidate) => candidate.key === JOURNEY_EMAIL)
  const ctx = {
    request: { id: 'request-1', personId: person.id, anchorDate: '2027-02-01' },
    step: {
      key: 'work_email_email',
      approval: 'people_team',
      output: null,
      definition: { action: JOURNEY_EMAIL, name: emailNames.workEmail },
    },
    definition: { documents: [{ title: emailNames.workEmail, body }] },
    now: new Date('2027-01-31T12:00:00Z'),
  } as unknown as ActionContext
  return action?.run(ctx)
}

describe('the Slack sign-up link on arrival', () => {
  it('goes in the work account e-mail with the work address', () => {
    expect(workEmail?.body).toContain('{slack_cadastro}')
    const filled = fillTemplate(workEmail?.body ?? '', {
      name: 'Aurora',
      leader: null,
      workEmail: person.workEmail,
      startDate: '2027-02-01',
      slackSignupUrl: 'https://join.example.com/signup',
    })
    expect(filled).toContain(
      'crie a sua conta no Slack com o mesmo e-mail por este link: https://join.example.com/signup',
    )
  })

  it('fills the link from the setting and leaves the draft ready for Gente', async () => {
    expect(await run('https://join.example.com/signup')).toMatchObject({
      status: 'done',
      output: { draft: 'Entre no Slack: https://join.example.com/signup', sentAt: null },
    })
  })

  it('leaves the Slack paragraph out when the setting is off', async () => {
    expect(await run(null, 'Oi!\n\nEntre no Slack: {slack_cadastro}\n\nAté logo.')).toMatchObject({
      status: 'done',
      output: { draft: 'Oi!\n\nAté logo.', sentAt: null },
    })
    const filled = fillTemplate(workEmail?.body ?? '', { name: 'Aurora', leader: null })
    expect(filled).not.toContain('Slack')
    expect(filled).not.toMatch(/\n{3}/)
    expect(fillTemplate('Oi!\n\n\nTchau.', { name: 'Aurora', leader: null })).toBe('Oi!\n\n\nTchau.')
  })

  it('reads an https link only', () => {
    expect(slackSignupUrlOf({})).toBeNull()
    expect(slackSignupUrlOf({ SLACK_SIGNUP_URL: ' https://join.example.com/signup ' })).toBe(
      'https://join.example.com/signup',
    )
    expect(() => slackSignupUrlOf({ SLACK_SIGNUP_URL: 'http://join.example.com' })).toThrow('https')
    expect(() => slackSignupUrlOf({ SLACK_SIGNUP_URL: 'not a link' })).toThrow('valid URL')
  })
})
