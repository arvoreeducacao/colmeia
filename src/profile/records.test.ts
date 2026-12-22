import { Hono } from 'hono'
import { beforeEach, describe, expect, it } from 'vitest'
import type { AuthEnv } from '../auth/middleware.js'
import type { Role, Viewer } from '../core/types.js'
import { examplePeopleIds } from '../org/fixtures.js'
import { createProfileApi } from './api.js'
import { type Declaration, declarationSchema } from './declaration.js'
import { exampleProfileData } from './fixtures.js'
import { historyBefore, payViewSchema } from './pay.js'
import { personalSchema } from './personal.js'
import { inMemoryProfileSource, type ProfileSource } from './source.js'

const id = (key: string) => examplePeopleIds[key] as string
const today = '2026-12-15'

let source: ProfileSource

beforeEach(() => {
  source = inMemoryProfileSource({
    ...exampleProfileData,
    fields: [...exampleProfileData.fields],
    events: [...exampleProfileData.events],
  })
})

async function call(as: string, roles: Role[], method: string, path: string, body?: unknown) {
  const viewer: Viewer = { personId: id(as), roles: ['employee', ...roles] }
  const app = new Hono<AuthEnv>()
  app.use('*', async (c, next) => {
    c.set('viewer', viewer)
    await next()
  })
  app.route('/', createProfileApi({ source, today: () => today }))
  const response = await app.request(`/people/${path}`, {
    method,
    headers: { 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
  const text = await response.text()
  return { status: response.status, body: text ? (JSON.parse(text) as unknown) : null }
}

const payOf = async (person: string) =>
  payViewSchema.parse((await call('joana', ['payroll'], 'GET', `${id(person)}/pay`)).body)
const raise = { effectiveDate: '2026-06-01', amount: '12500.00', reason: 'merit' }

describe('salary history', () => {
  it('lists each salary with the raise against the one before, newest first', async () => {
    const { status, body } = await call('lara', [], 'GET', `${id('lara')}/pay`)
    expect(status).toBe(200)
    const pay = payViewSchema.parse(body)
    expect(pay.canRecord).toBe(false)
    expect(pay.current).toEqual({ amount: '11500.00', effectiveDate: '2025-08-01' })
    expect(pay.entries.map((entry) => [entry.effectiveDate, entry.amount, entry.change])).toEqual([
      ['2025-08-01', '11500.00', 21.1],
      ['2025-03-01', '9500.00', 5.6],
      ['2024-02-01', '9000.00', null],
    ])
  })

  it('stays closed to the leaders, the people team and the administrators', async () => {
    for (const [who, roles] of [
      ['igor', []],
      ['teresa', []],
      ['marta', ['people_team', 'admin']],
      ['diego', []],
    ] as const) {
      expect((await call(who, [...roles], 'GET', `${id('lara')}/pay`)).status).toBe(403)
      expect((await call(who, [...roles], 'POST', `${id('lara')}/pay`, raise)).status).toBe(403)
    }
  })

  it('takes a new salary from payroll and makes it the current one', async () => {
    expect((await call('joana', ['payroll'], 'POST', `${id('lara')}/pay`, raise)).status).toBe(204)
    const pay = await payOf('lara')
    expect(pay.canRecord).toBe(true)
    expect(pay.current).toEqual({ amount: '12500.00', effectiveDate: '2026-06-01' })
    expect(pay.entries[0]).toMatchObject({ change: 8.7, reason: 'merit' })
    const payroll: Viewer = { personId: id('joana'), roles: ['payroll'] }
    expect(await source.readField(payroll, id('lara'), 'salary', 'test')).toBe('12500.00')
  })

  it('keeps the current salary when payroll fills in an older one', async () => {
    const older = { effectiveDate: '2024-09-01', amount: '9200.00', reason: 'other' }
    expect((await call('joana', ['payroll'], 'POST', `${id('lara')}/pay`, older)).status).toBe(204)
    const pay = await payOf('lara')
    expect(pay.current?.amount).toBe('11500.00')
    expect(pay.entries).toHaveLength(4)
  })

  it('refuses a second salary on the same day, a day still to come and a value that is not one', async () => {
    const send = (body: object) => call('joana', ['payroll'], 'POST', `${id('lara')}/pay`, body)
    expect(await send({ ...raise, effectiveDate: '2025-08-01' })).toEqual({
      status: 409,
      body: { error: 'same_date' },
    })
    expect((await send({ ...raise, effectiveDate: '2026-12-16' })).status).toBe(422)
    expect((await send({ ...raise, amount: '12.500,00' })).status).toBe(422)
    expect((await send({ ...raise, reason: 'gift' })).status).toBe(422)
    expect((await payOf('lara')).entries).toHaveLength(3)
  })

  it('takes the first salary of someone who is still to arrive', async () => {
    const elisa = exampleProfileData.people.find((person) => person.id === id('elisa'))
    const first = { effectiveDate: elisa?.startDate, amount: '7000.00', reason: 'hired' }
    expect((await call('joana', ['payroll'], 'POST', `${id('elisa')}/pay`, first)).status).toBe(204)
    expect((await payOf('elisa')).current?.amount).toBe('7000.00')
  })

  it('never lets payroll change their own salary', async () => {
    expect((await call('joana', ['payroll'], 'GET', `${id('joana')}/pay`)).body).toMatchObject({
      canRecord: false,
    })
    expect((await call('joana', ['payroll'], 'POST', `${id('joana')}/pay`, raise)).status).toBe(403)
  })

  it('removes a wrong entry and goes back to the one before', async () => {
    const [latest] = (await payOf('lara')).entries
    const remove = (entry?: string) => call('joana', ['payroll'], 'DELETE', `${id('lara')}/pay/${entry}`)
    expect((await remove(latest?.id)).status).toBe(204)
    expect((await payOf('lara')).current?.amount).toBe('9500.00')
    expect((await remove(latest?.id)).status).toBe(404)
  })

  it('starts the history from the salary recorded before the history existed', async () => {
    expect(await payOf('hugo')).toMatchObject({
      current: { amount: '8200.00', effectiveDate: null },
      entries: [{ amount: '8200.00', reason: null, change: null }],
    })
    await call('joana', ['payroll'], 'POST', `${id('hugo')}/pay`, raise)
    expect((await payOf('hugo')).entries.map((entry) => entry.amount)).toEqual(['12500.00', '8200.00'])
    expect(
      historyBefore('8200.00', [
        { type: 'hired', occurredAt: '2024-01-01T12:00:00.000Z' },
        { type: 'salary_changed', occurredAt: '2025-05-02T12:00:00.000Z' },
      ]),
    ).toMatchObject([{ effectiveDate: '2025-05-02', reason: 'promotion' }])
    expect(historyBefore(null, [])).toEqual([])
  })
})

describe('contact', () => {
  const contact = (person: string) => `${id(person)}/contact`
  const read = async (as: string, roles: Role[] = []) =>
    personalSchema.parse((await call(as, roles, 'GET', `${id('lara')}/personal`)).body)

  it('is changed by the person, and payroll sees what changed and when', async () => {
    const body = { phone: ' (11) 98888-0001 ', emergency_contact: 'Nina, irmã, (11) 90000-0209' }
    expect((await read('lara')).canEditContact).toBe(true)
    expect((await call('lara', [], 'PUT', contact('lara'), body)).status).toBe(204)
    const seen = await read('joana', ['payroll'])
    const of = (field: string) => seen.fields.find((item) => item.field === field)
    expect(seen.canEditContact).toBe(false)
    expect(of('phone')).toMatchObject({ value: '(11) 98888-0001', changedAt: expect.any(String) })
    expect(of('emergency_contact')?.changedAt).not.toBeNull()
    expect(of('address')).toMatchObject({ value: 'Rua do Favo, 25, Campinas', changedAt: null })
  })

  it('keeps no record of a value that stayed the same', async () => {
    const same = { address: 'Rua do Favo, 25, Campinas' }
    expect((await call('lara', [], 'PUT', contact('lara'), same)).status).toBe(204)
    expect((await read('lara')).fields.every((field) => field.changedAt === null)).toBe(true)
  })

  it('is closed to everyone else, whatever the role', async () => {
    for (const [who, roles] of [
      ['igor', []],
      ['marta', ['people_team', 'admin']],
      ['joana', ['payroll']],
    ] as const) {
      const body = { phone: '(11) 98888-0001' }
      expect((await call(who, [...roles], 'PUT', contact('lara'), body)).status).toBe(403)
    }
  })

  it('refuses a wrong value whole and only the emergency contact may be empty', async () => {
    const send = (body: object) => call('lara', [], 'PUT', contact('lara'), body)
    expect(await send({ address: 'Rua Nova, 10, Campinas', phone: '123' })).toEqual({
      status: 422,
      body: { error: 'invalid', field: 'phone' },
    })
    expect((await send({ birth_date: '2026-12-15' })).status).toBe(422)
    expect((await send({ birth_date: '1990-02-31' })).status).toBe(422)
    expect((await send({ address: '  ' })).status).toBe(422)
    expect((await send({ cpf: '000' })).status).toBe(422)
    expect((await send({})).status).toBe(422)
    expect((await read('lara')).fields.find((field) => field.field === 'address')?.changedAt).toBeNull()
    expect((await send({ emergency_contact: '' })).status).toBe(204)
  })
})

describe('education', () => {
  const degree = {
    level: 'masters',
    course: 'Design de Interação',
    institution: null,
    status: 'completed',
    endYear: 2023,
  }
  const educationOf = async (person: string) =>
    personalSchema.parse((await call('marta', ['people_team'], 'GET', `${id(person)}/personal`)).body)

  it('comes with the personal data, what is in progress first', async () => {
    const personal = await educationOf('lara')
    expect(personal.canEditEducation).toBe(true)
    expect(personal.education.map((entry) => entry.course)).toEqual([
      'Engenharia de Dados',
      'Ciência da Computação',
    ])
    expect(personal.fields.map((entry) => entry.field)).toEqual([
      'phone',
      'birth_date',
      'address',
      'emergency_contact',
    ])
  })

  it('is added, changed and removed by the person or the people team', async () => {
    const base = `${id('diego')}/education`
    expect((await call('diego', [], 'POST', base, degree)).status).toBe(204)
    const [added] = (await educationOf('diego')).education
    expect(added).toMatchObject(degree)
    const changed = { ...degree, institution: 'Universidade do Vale' }
    expect((await call('marta', ['people_team'], 'PUT', `${base}/${added?.id}`, changed)).status).toBe(204)
    expect((await educationOf('diego')).education).toEqual([{ ...changed, id: added?.id }])
    expect((await call('diego', [], 'DELETE', `${base}/${added?.id}`)).status).toBe(204)
    expect((await educationOf('diego')).education).toEqual([])
    expect((await call('diego', [], 'DELETE', `${base}/${added?.id}`)).status).toBe(404)
  })

  it('is closed to leaders and colleagues, and payroll only reads it', async () => {
    const base = id('lara')
    for (const who of ['igor', 'diego']) {
      expect((await call(who, [], 'GET', `${base}/personal`)).status).toBe(403)
      expect((await call(who, [], 'POST', `${base}/education`, degree)).status).toBe(403)
    }
    expect((await call('joana', ['payroll'], 'GET', `${base}/personal`)).body).toMatchObject({
      canEditEducation: false,
    })
    expect((await call('joana', ['payroll'], 'POST', `${base}/education`, degree)).status).toBe(403)
  })

  it('asks for the course, except for basic schooling, and stops at the limit', async () => {
    const base = `${id('lara')}/education`
    const send = (body: object) => call('lara', [], 'POST', base, body)
    expect((await send({ ...degree, course: null })).status).toBe(422)
    expect((await send({ ...degree, level: 'high_school', course: null })).status).toBe(204)
    for (let count = 3; count < 20; count += 1) expect((await send(degree)).status).toBe(204)
    expect((await send(degree)).status).toBe(409)
  })
})

describe('self declaration', () => {
  const answers: Declaration = { raceColor: 'black', genderIdentity: 'non_binary', disability: null }
  const path = `${id('lara')}/self-declaration`

  it('is written, read and erased only by the person', async () => {
    expect((await call('lara', [], 'PUT', path, answers)).status).toBe(204)
    expect(declarationSchema.parse((await call('lara', [], 'GET', path)).body)).toEqual(answers)
    const nothing = { raceColor: null, genderIdentity: null, disability: null }
    expect((await call('lara', [], 'PUT', path, nothing)).status).toBe(204)
    expect((await call('lara', [], 'GET', path)).body).toEqual(nothing)
    const self: Viewer = { personId: id('lara'), roles: ['employee'] }
    expect(await source.readField(self, id('lara'), 'self_declaration', 'test')).toBeNull()
  })

  it('is closed to everyone else, whatever the role', async () => {
    for (const [who, roles] of [
      ['igor', []],
      ['marta', ['people_team', 'admin']],
      ['joana', ['payroll']],
    ] as const) {
      expect((await call(who, [...roles], 'GET', path)).status).toBe(403)
      expect((await call(who, [...roles], 'PUT', path, answers)).status).toBe(403)
    }
  })
})
