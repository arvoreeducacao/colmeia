import { type Context, Hono } from 'hono'
import { z } from 'zod'
import type { AuthEnv } from '../auth/middleware.js'
import { FieldReadDenied } from '../core/fields.js'
import { asSeenBy } from '../core/leave.js'
import type { Person } from '../core/types.js'
import { changeContact, contactInputSchema } from './contact.js'
import { declarationSchema, isEmptyDeclaration, parseDeclaration } from './declaration.js'
import { changeEducation, educationInputSchema, type RecordResult } from './education.js'
import { profilePurpose } from './fields.js'
import { historyPartSchema, loadHistory } from './history.js'
import {
  canRecordSalary,
  latestSalaryDate,
  loadPay,
  recordSalary,
  removeSalary,
  salaryInputSchema,
} from './pay.js'
import { loadPersonal } from './personal.js'
import { buildPeopleList, loadProfile } from './profile.js'
import type { ProfileSource } from './source.js'
import { buildMyTeam } from './team.js'

export type ProfileApiDeps = {
  source: ProfileSource
  today?: () => string
}

const utcToday = () => new Date().toISOString().slice(0, 10)
const personIdSchema = z.uuid()

const refusals = {
  forbidden: 403,
  not_found: 404,
  too_many: 409,
  same_date: 409,
  invalid_date: 422,
} as const

const refuse = (c: Context, status: keyof typeof refusals) => c.json({ error: status }, refusals[status])

const bodyOf = (c: Context): Promise<unknown> => c.req.json().catch(() => null)

export function createProfileApi({ source, today = utcToday }: ProfileApiDeps): Hono<AuthEnv> {
  const app = new Hono<AuthEnv>()
  app.get('/people', async (c) => {
    const [people, teams, positions] = await Promise.all([
      source.listPeople(),
      source.listTeams(),
      source.listPositions(),
    ])
    return c.json(
      buildPeopleList({ people: asSeenBy(c.get('viewer'), people), teams, positions, today: today() }),
    )
  })
  app.get('/team', async (c) => {
    const [people, teams, positions] = await Promise.all([
      source.listPeople(),
      source.listTeams(),
      source.listPositions(),
    ])
    return c.json(
      buildMyTeam({ people, teams, positions, viewerId: c.get('viewer').personId, today: today() }),
    )
  })
  app.get('/people/:personId', async (c) => {
    const personId = personIdSchema.safeParse(c.req.param('personId'))
    if (!personId.success) return c.json({ error: 'not_found' }, 404)
    const profile = await loadProfile({
      source,
      viewer: c.get('viewer'),
      personId: personId.data,
      today: today(),
    })
    if (!profile) return c.json({ error: 'not_found' }, 404)
    return c.json(profile)
  })
  app.get('/people/:personId/history/:part', async (c) => {
    const personId = personIdSchema.safeParse(c.req.param('personId'))
    const part = historyPartSchema.safeParse(c.req.param('part'))
    if (!personId.success || !part.success) return c.json({ error: 'not_found' }, 404)
    const result = await loadHistory({
      source,
      viewer: c.get('viewer'),
      personId: personId.data,
      part: part.data,
    })
    if (result.status === 'not_found') return c.json({ error: 'not_found' }, 404)
    if (result.status === 'forbidden') return c.json({ error: 'forbidden' }, 403)
    return c.json(result.history)
  })

  const subjectOf = async (c: Context): Promise<Person | undefined> => {
    const personId = personIdSchema.safeParse(c.req.param('personId'))
    return personId.success ? source.getPerson(personId.data) : undefined
  }
  const answer = <T>(c: Context, result: RecordResult<T>) =>
    result.status === 'ok' ? c.body(null, 204) : refuse(c, result.status)

  app.onError((error, c) => {
    if (error instanceof FieldReadDenied) return refuse(c, 'forbidden')
    throw error
  })

  app.get('/people/:personId/personal', async (c) => {
    const person = await subjectOf(c)
    if (!person) return refuse(c, 'not_found')
    return c.json(await loadPersonal(source, c.get('viewer'), person.id))
  })
  app.put('/people/:personId/contact', async (c) => {
    const person = await subjectOf(c)
    if (!person) return refuse(c, 'not_found')
    const input = contactInputSchema.safeParse(await bodyOf(c))
    if (!input.success) return c.json({ error: 'invalid' }, 422)
    const result = await changeContact(source, c.get('viewer'), person.id, input.data, {
      today: today(),
      now: new Date(),
    })
    if (result.status === 'invalid') return c.json({ error: 'invalid', field: result.field }, 422)
    return result.status === 'ok' ? c.body(null, 204) : refuse(c, result.status)
  })
  app.post('/people/:personId/education', async (c) => {
    const person = await subjectOf(c)
    if (!person) return refuse(c, 'not_found')
    const input = educationInputSchema.safeParse(await bodyOf(c))
    if (!input.success) return c.json({ error: 'invalid' }, 422)
    return answer(
      c,
      await changeEducation(source, c.get('viewer'), person.id, { kind: 'add', input: input.data }),
    )
  })
  app.put('/people/:personId/education/:entryId', async (c) => {
    const person = await subjectOf(c)
    if (!person) return refuse(c, 'not_found')
    const input = educationInputSchema.safeParse(await bodyOf(c))
    if (!input.success) return c.json({ error: 'invalid' }, 422)
    const id = c.req.param('entryId')
    return answer(
      c,
      await changeEducation(source, c.get('viewer'), person.id, { kind: 'update', id, input: input.data }),
    )
  })
  app.delete('/people/:personId/education/:entryId', async (c) => {
    const person = await subjectOf(c)
    if (!person) return refuse(c, 'not_found')
    const id = c.req.param('entryId')
    return answer(c, await changeEducation(source, c.get('viewer'), person.id, { kind: 'remove', id }))
  })

  app.get('/people/:personId/pay', async (c) => {
    const person = await subjectOf(c)
    if (!person) return refuse(c, 'not_found')
    return c.json(await loadPay({ source, viewer: c.get('viewer'), person, today: today() }))
  })
  app.post('/people/:personId/pay', async (c) => {
    const person = await subjectOf(c)
    if (!person) return refuse(c, 'not_found')
    if (!canRecordSalary(c.get('viewer'), person.id)) return refuse(c, 'forbidden')
    const input = salaryInputSchema.safeParse(await bodyOf(c))
    if (!input.success) return c.json({ error: 'invalid' }, 422)
    if (input.data.effectiveDate > latestSalaryDate(person, today())) return refuse(c, 'invalid_date')
    return answer(c, await recordSalary(source, c.get('viewer'), person.id, input.data))
  })
  app.delete('/people/:personId/pay/:entryId', async (c) => {
    const person = await subjectOf(c)
    if (!person) return refuse(c, 'not_found')
    if (!canRecordSalary(c.get('viewer'), person.id)) return refuse(c, 'forbidden')
    return answer(c, await removeSalary(source, c.get('viewer'), person.id, c.req.param('entryId')))
  })

  app.get('/people/:personId/self-declaration', async (c) => {
    const person = await subjectOf(c)
    if (!person) return refuse(c, 'not_found')
    const stored = await source.readField(c.get('viewer'), person.id, 'self_declaration', profilePurpose)
    return c.json(parseDeclaration(stored))
  })
  app.put('/people/:personId/self-declaration', async (c) => {
    const person = await subjectOf(c)
    if (!person) return refuse(c, 'not_found')
    if (c.get('viewer').personId !== person.id) return refuse(c, 'forbidden')
    const input = declarationSchema.safeParse(await bodyOf(c))
    if (!input.success) return c.json({ error: 'invalid' }, 422)
    const next = isEmptyDeclaration(input.data) ? null : JSON.stringify(input.data)
    await source.writeField(person.id, 'self_declaration', next)
    return c.body(null, 204)
  })
  return app
}
