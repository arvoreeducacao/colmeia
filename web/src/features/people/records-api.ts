import type { z } from 'zod'
import type { AuthEnv } from '../../../../src/auth/middleware.js'
import type { ContactInput } from '../../../../src/profile/contact.js'
import { type Declaration, declarationSchema } from '../../../../src/profile/declaration.js'
import type { EducationInput } from '../../../../src/profile/education.js'
import { type PayView, payViewSchema, type SalaryInput } from '../../../../src/profile/pay.js'
import { type Personal, personalSchema } from '../../../../src/profile/personal.js'
import { ApiError, fetchJsonOr } from '../../api/fetch-json.js'
import { announceChange } from '../../api/use-resource.js'
import type { Session } from '../../session/session.js'
import { localToday } from './format.js'
import { personPath } from './load.js'

export const recordErrors = ['same_date', 'invalid_date', 'too_many', 'failed'] as const
export type RecordErrorCode = (typeof recordErrors)[number]

export class RecordError extends Error {
  constructor(readonly code: RecordErrorCode) {
    super(`the record was not saved: ${code}`)
  }
}

export const codeOf = (error: unknown): RecordErrorCode =>
  error instanceof RecordError ? error.code : 'failed'

async function exampleRequest(path: string, session: Session, init?: RequestInit): Promise<Response> {
  const [{ Hono }, { createProfileApi }, { inMemoryProfileSource }, { exampleProfileData }] =
    await Promise.all([
      import('hono'),
      import('../../../../src/profile/api.js'),
      import('../../../../src/profile/source.js'),
      import('../../../../src/profile/fixtures.js'),
    ])
  const app = new Hono<AuthEnv>()
  app.use('*', async (c, next) => {
    c.set('viewer', { personId: session.person.id, roles: session.roles })
    await next()
  })
  app.route(
    '/api/profile',
    createProfileApi({ source: inMemoryProfileSource(exampleProfileData), today: localToday }),
  )
  return app.request(path, init)
}

function loadRecord<Schema extends z.ZodType>(
  path: string,
  schema: Schema,
  session: Session,
): (signal: AbortSignal) => Promise<z.infer<Schema>> {
  const example = async (): Promise<z.infer<Schema>> => {
    const response = await exampleRequest(path, session)
    if (!response.ok) throw new ApiError(response.status, path)
    return schema.parse(await response.json())
  }
  return (signal) =>
    fetchJsonOr(path, schema, { signal, fallback: import.meta.env.DEV ? example : undefined })
}

async function send(path: string, method: string, session: Session, body?: unknown): Promise<void> {
  const init: RequestInit = {
    method,
    credentials: 'same-origin',
    headers: { accept: 'application/json', 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }
  let response = await fetch(path, init)
  if (import.meta.env.DEV && response.status >= 500) response = await exampleRequest(path, session, init)
  if (response.ok) {
    announceChange()
    return
  }
  const refused = (await response.json().catch(() => null)) as { error?: string } | null
  throw new RecordError(recordErrors.find((code) => code === refused?.error) ?? 'failed')
}

const personalPath = (personId: string) => `${personPath(personId)}/personal`
const contactPath = (personId: string) => `${personPath(personId)}/contact`
const educationPath = (personId: string) => `${personPath(personId)}/education`
const payPath = (personId: string) => `${personPath(personId)}/pay`
const declarationPath = (personId: string) => `${personPath(personId)}/self-declaration`

export const loadPersonal = (
  personId: string,
  session: Session,
): ((signal: AbortSignal) => Promise<Personal>) => loadRecord(personalPath(personId), personalSchema, session)

export const loadPay = (personId: string, session: Session): ((signal: AbortSignal) => Promise<PayView>) =>
  loadRecord(payPath(personId), payViewSchema, session)

export const loadDeclaration = (
  personId: string,
  session: Session,
): ((signal: AbortSignal) => Promise<Declaration>) =>
  loadRecord(declarationPath(personId), declarationSchema, session)

export const saveContact = (personId: string, session: Session, input: ContactInput) =>
  send(contactPath(personId), 'PUT', session, input)

export function saveEducation(
  personId: string,
  session: Session,
  input: EducationInput,
  entryId?: string,
): Promise<void> {
  return entryId
    ? send(`${educationPath(personId)}/${encodeURIComponent(entryId)}`, 'PUT', session, input)
    : send(educationPath(personId), 'POST', session, input)
}

export const removeEducation = (personId: string, session: Session, entryId: string) =>
  send(`${educationPath(personId)}/${encodeURIComponent(entryId)}`, 'DELETE', session)

export const saveSalary = (personId: string, session: Session, input: SalaryInput) =>
  send(payPath(personId), 'POST', session, input)

export const removeSalary = (personId: string, session: Session, entryId: string) =>
  send(`${payPath(personId)}/${encodeURIComponent(entryId)}`, 'DELETE', session)

export const saveDeclaration = (personId: string, session: Session, answers: Declaration) =>
  send(declarationPath(personId), 'PUT', session, answers)
