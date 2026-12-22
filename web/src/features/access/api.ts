import { z } from 'zod'
import { fetchJsonOr } from '../../api/fetch-json.js'

export const accessApi = '/api/access'

const cell = z.enum(['has', 'add', 'remove', 'none'])
export type Cell = z.infer<typeof cell>

const note = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('left'), date: z.string().nullable() }),
  z.object({ kind: z.literal('joining'), date: z.string() }),
  z.object({
    kind: z.literal('moved'),
    fromPositionId: z.string().nullable(),
    toPositionId: z.string().nullable(),
  }),
])
export type PersonNote = z.infer<typeof note>

const taskState = z.object({
  state: z.enum(['open', 'running', 'done', 'error']),
  error: z.string().nullable(),
})
export type TaskState = z.infer<typeof taskState>

const reading = z.object({
  id: z.string(),
  name: z.string(),
  icon: z.string(),
  state: z.enum(['off', 'ok', 'failed']),
  readAt: z.string().nullable(),
  reason: z.string().nullable().default(null),
  accounts: z.number(),
  strays: z.array(
    z.object({
      label: z.string(),
      name: z.string().nullable(),
      kind: z.enum(['company', 'outside', 'service']).default('company'),
    }),
  ),
})
export type Reading = z.infer<typeof reading>

const unregistered = z.object({
  email: z.string(),
  name: z.string().nullable(),
  title: z.string().nullable(),
  since: z.string().nullable(),
  guest: z.boolean(),
  outside: z.boolean(),
})
export type Unregistered = z.infer<typeof unregistered>

export const boardSchema = z.object({
  systems: z.array(z.object({ id: z.string(), name: z.string(), icon: z.string().nullable() })),
  reading: z.array(reading).default([]),
  unregistered: z.array(unregistered).default([]),
  positions: z.array(z.object({ id: z.string(), title: z.string(), archived: z.boolean().optional() })),
  packages: z.array(
    z.object({
      positionId: z.string(),
      items: z.array(z.object({ systemId: z.string(), scope: z.string().nullable() })),
    }),
  ),
  people: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      positionId: z.string().nullable(),
      teamId: z.string().nullable(),
      status: z.string(),
      note: note.nullable(),
      cells: z.record(z.string(), cell),
      tasks: z.record(z.string(), z.string()),
      taskStates: z.record(z.string(), taskState).default({}),
    }),
  ),
  leftovers: z.object({
    taskIds: z.array(z.string()),
    people: z.array(
      z.object({
        id: z.string(),
        name: z.string(),
        reason: z.enum(['offboarded', 'position_changed', 'package_changed']),
      }),
    ),
    accounts: z
      .array(
        z.object({
          personId: z.string(),
          systemId: z.string(),
          held: z
            .array(z.object({ account: z.string(), by: z.enum(['email', 'alias', 'name', 'login']) }))
            .default([]),
        }),
      )
      .default([]),
  }),
  pendingGrants: z.number(),
})
export type AccessBoard = z.infer<typeof boardSchema>
export type AccessRow = AccessBoard['people'][number]

async function example(): Promise<AccessBoard> {
  return (await import('./example-data.js')).boardWithLeavers
}

export const loadBoard = (signal: AbortSignal) =>
  fetchJsonOr(`${accessApi}/board`, boardSchema, {
    signal,
    fallback: import.meta.env.DEV ? example : undefined,
  })

async function send(method: 'POST' | 'PUT', path: string, payload: unknown = {}) {
  const response = await fetch(`${accessApi}${path}`, {
    method,
    credentials: 'same-origin',
    headers: { accept: 'application/json', 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  })
  if (!response.ok) throw new Error(`access request failed with ${response.status}`)
}

const post = (path: string, payload: unknown = {}) => send('POST', path, payload)

export const completeTask = (taskId: string) => post(`/tasks/${encodeURIComponent(taskId)}/done`)

export const completeLeftovers = (taskIds: readonly string[]) => post('/tasks/leftovers/done', { taskIds })

const removalSchema = z.object({ done: z.number(), byHand: z.number(), failed: z.number() })
export type LeftoverRemoval = z.infer<typeof removalSchema>

async function postJson<T extends z.ZodType>(path: string, schema: T): Promise<z.infer<T>> {
  const response = await fetch(`${accessApi}${path}`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { accept: 'application/json', 'content-type': 'application/json' },
    body: '{}',
  })
  if (!response.ok) throw new Error(`access request failed with ${response.status}`)
  return schema.parse(await response.json())
}

export const removeLeftovers = () => postJson('/tasks/leftovers/remove', removalSchema)

export const readNow = async () =>
  (await postJson('/readings/refresh', z.object({ state: z.enum(['read', 'busy', 'off']) }))).state

export type RegistrationInput = {
  email: string
  name: string
  positionId: string
  teamId: string
  leaderId: string | null
  startDate: string
  seniorityId: string | null
}

export const registerPerson = (input: RegistrationInput) => post('/unregistered/register', input)

export const setOutside = (email: string, outside: boolean) =>
  send('PUT', '/unregistered/outside', { email, outside })

export type SystemInput = { id: string; name: string; icon: string | null }

export type PackageItemInput = { systemId: string; scope: string | null }

export const saveSystem = ({ id, name, icon }: SystemInput) =>
  send('PUT', `/systems/${encodeURIComponent(id)}`, { name, icon })

export const savePackage = (positionId: string, items: readonly PackageItemInput[]) =>
  send('PUT', `/packages/${encodeURIComponent(positionId)}`, { items })

export const executorSchema = z.object({
  mode: z.enum(['off', 'read', 'on']),
  readAt: z.string().nullable(),
  error: z.string().nullable(),
  systems: z.array(z.object({ id: z.string(), name: z.string(), grant: z.boolean(), revoke: z.boolean() })),
  canCheck: z.boolean(),
})
export type ExecutorStatus = z.infer<typeof executorSchema>

const executorOff: ExecutorStatus = { mode: 'off', readAt: null, error: null, systems: [], canCheck: false }

async function executorExample(): Promise<ExecutorStatus> {
  return (await import('./example-data.js')).executorExample
}

export const loadExecutor = (signal: AbortSignal) =>
  fetchJsonOr(`${accessApi}/executor`, executorSchema, {
    signal,
    fallback: import.meta.env.DEV ? executorExample : () => executorOff,
  })

export type CheckAction = 'grant' | 'revoke'

export type CheckResult =
  | { ok: true; outcome: 'done' | 'absent' | 'existing' | 'needs_person'; detail: string | null }
  | { ok: false; error: string; detail: string | null }

const checkAnswer = z.union([
  z.object({
    outcome: z.enum(['done', 'absent', 'existing', 'needs_person']),
    detail: z.string().nullable().default(null),
  }),
  z.object({ error: z.string(), detail: z.string().nullable().default(null) }),
])

export async function orderCheck(input: {
  action: CheckAction
  system: string
  email: string
}): Promise<CheckResult> {
  const response = await fetch(`${accessApi}/executor/check`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { accept: 'application/json', 'content-type': 'application/json' },
    body: JSON.stringify(input),
  })
  const parsed = checkAnswer.safeParse(await response.json().catch(() => undefined))
  if (!parsed.success) return { ok: false, error: 'failed', detail: null }
  if ('outcome' in parsed.data) return { ok: true, ...parsed.data }
  return { ok: false, ...parsed.data }
}
