import { describe, expect, it } from 'vitest'
import type { Viewer } from '../../core/types.js'
import { InMemoryTimeClockRepository } from '../repository.js'
import { memoryPeople, testPerson } from '../testing.js'
import { InMemoryTimeOffRepository } from '../time-off/repository.js'
import { InMemoryOwnClockRepository } from './repository.js'
import { OwnClockService } from './service.js'
import { createTimeClockSlackHandler, TIME_CLOCK_PREFIX, timeClockText } from './slack.js'
import { defaultClockSettings } from './types.js'

const lucia = testPerson('00000000-0000-4000-8000-000000000002', 'Lucia Ferraz', null)
const rafael = testPerson('00000000-0000-4000-8000-000000000003', 'Rafael Lima', null)
const viewer = (personId: string): Viewer => ({ personId, roles: ['employee'] })

async function setup(startsOn: string | null = '2027-03-01', source: 'colmeia' | 'external' = 'colmeia') {
  let now = new Date('2027-03-10T09:02:00-03:00')
  const punches = new InMemoryTimeClockRepository()
  const repository = new InMemoryOwnClockRepository(punches)
  repository.contracts.push({ personId: lucia.id, contractType: 'CLT', employer: null })
  await repository.saveSettings({ ...defaultClockSettings, startsOn, contractTypes: ['CLT'] })
  const service = new OwnClockService({
    repository,
    punches,
    timeOff: new InMemoryTimeOffRepository(),
    people: memoryPeople([lucia, rafael]),
    receiptCode: (value) => Buffer.from(value).toString('base64url'),
    timeZone: 'America/Sao_Paulo',
    extraDaysOff: [],
    source,
    punchUrl: source === 'external' ? 'https://ponto.example.com' : null,
    external:
      source === 'external'
        ? {
            status: async () => ({ configured: true, lastReadAt: '2027-03-10T11:55:00.000Z', error: null }),
            activePeople: () => new Set([lucia.id]),
          }
        : undefined,
    now: () => now,
  })
  const handler = createTimeClockSlackHandler(service, () => 'ref-1')
  return {
    handler,
    at: (instant: string) => {
      now = new Date(instant)
    },
  }
}

const buttonOf = (message: { blocks?: unknown[] } | undefined) => {
  const actions = message?.blocks?.find((block) => (block as { type: string }).type === 'actions') as
    | { elements: { text: { text: string }; value: string }[] }
    | undefined
  const button = actions?.elements[0]
  return button
    ? { label: button.text.text, value: JSON.parse(button.value) as { ref: string; choice: string } }
    : null
}

describe('time clock in Slack', () => {
  it('asks before punching and replaces the question with the receipt', async () => {
    const { handler } = await setup()
    const started = await handler.start(viewer(lucia.id), 'bater ponto')
    expect(started).toMatchObject({ subjectRef: `${TIME_CLOCK_PREFIX}ref-1`, status: 'asked' })
    expect(started.forget).toBeUndefined()
    expect(started.messages[0]?.text).toBe('Registrar a sua entrada agora?')
    const button = buttonOf(started.messages[0])
    expect(button).toEqual({
      label: 'Registrar entrada',
      value: { ref: started.subjectRef, choice: 'not_started' },
    })
    const chosen = await handler.choose(viewer(lucia.id), started.subjectRef, button?.value.choice ?? '')
    expect(chosen).toMatchObject({ status: 'done', forget: true, messages: [] })
    expect(chosen.replace?.text).toMatch(
      /^Entrada registrada às \*09:02\*\. Comprovante 000001, código [0-9A-F]{4}( [0-9A-F]{4}){3}\.$/,
    )
  })

  it('tells how the day goes and offers the next punch', async () => {
    const { handler, at } = await setup()
    const first = await handler.start(viewer(lucia.id), 'cheguei')
    await handler.choose(viewer(lucia.id), first.subjectRef, 'not_started')
    at('2027-03-10T12:43:00-03:00')
    const second = await handler.start(viewer(lucia.id), 'saindo pro almoço')
    expect(second.messages[0]?.text).toBe(
      'Hoje você trabalhou 3 h 41 min. Faltam 4 h 19 min para as 8 h do dia. Registrar a sua saída para o intervalo agora?',
    )
    expect(buttonOf(second.messages[0])?.value.choice).toBe('working')
  })

  it('refuses an old button after the status changed', async () => {
    const { handler, at } = await setup()
    const started = await handler.start(viewer(lucia.id), 'bater ponto')
    await handler.choose(viewer(lucia.id), started.subjectRef, 'not_started')
    at('2027-03-10T09:10:00-03:00')
    const error = await handler.choose(viewer(lucia.id), started.subjectRef, 'not_started').catch((e) => e)
    expect(handler.failure(error)).toEqual({ text: timeClockText.statusChanged })
  })

  it('answers without a button when the clock is off or the person does not punch', async () => {
    const off = await setup(null)
    expect(await off.handler.start(viewer(lucia.id), 'bater ponto')).toMatchObject({
      forget: true,
      messages: [{ text: timeClockText.off }],
    })
    const on = await setup()
    expect(await on.handler.start(viewer(rafael.id), 'bater ponto')).toMatchObject({
      forget: true,
      messages: [{ text: timeClockText.notRequired }],
    })
  })

  it('points to the external time clock instead of punching', async () => {
    const { handler } = await setup('2027-03-01', 'external')
    const started = await handler.start(viewer(lucia.id), 'bater ponto')
    expect(started).toMatchObject({ status: 'done', forget: true })
    expect(started.messages[0]?.text).toBe(timeClockText.external)
    const actions = started.messages[0]?.blocks?.find(
      (block) => (block as { type: string }).type === 'actions',
    ) as { elements: { url: string }[] } | undefined
    expect(actions?.elements[0]?.url).toBe('https://ponto.example.com')
  })
})
