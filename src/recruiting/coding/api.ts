import { type Context, Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { setCookie } from 'hono/cookie'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { z } from 'zod'
import { ModelGatewayError } from '../../agents/gateway.js'
import type { AuthEnv } from '../../auth/middleware.js'
import { FileReaderBusy, FileUnreadable, readIsolated } from '../../files/isolated.js'
import { isPeopleTeam } from '../../flows/policy.js'
import { RecruitingError, viewerReader } from '../context.js'
import type { CodingAction } from './activity.js'
import { type AgentClient, AgentError } from './agent.js'
import { isAgentKey, MAIN_AGENT, MAX_AGENTS } from './agents.js'
import {
  BROWSER_COOKIE,
  BROWSER_COOKIE_SECONDS,
  browserCookiePath,
  browserKeyIn,
  newBrowserKey,
} from './browser-lock.js'
import {
  type ChallengeStatus,
  CODING_FORMATS,
  CODING_MODELS,
  canPublish,
  challengeInputSchema,
  challengeSettingsSchema,
} from './challenge.js'
import { CHALLENGE_ZIP_BYTES, ChallengeZipError, challengeZipErrorCodes } from './challenge-zip.js'
import { type CodingInvites, MAX_INVITES } from './invites.js'
import { codingLocaleSchema } from './locale.js'
import { mcpNameSchema, pastedMcpServers } from './mcp-servers.js'
import { DEFAULT_PREP_KIT, prepKitSchema, prepMarks } from './prep.js'
import { SandboxUnavailableError } from './sandbox.js'
import { type CodingService, LONG_PASTE_CHARS } from './service.js'
import {
  checkClaudeMd,
  nameFromArchive,
  pastedSkill,
  SETUP_LIMITS,
  SetupError,
  setupErrorCodes,
  skillNameSchema,
  withMcpServers,
  withSkills,
} from './setup.js'
import type { CodingStore } from './store.js'

const errorStatus: Record<RecruitingError['code'], ContentfulStatusCode> = {
  not_found: 404,
  forbidden: 403,
  invalid_state: 409,
  invalid_input: 400,
  duplicate: 409,
  no_slot: 409,
  in_use: 423,
  unprocessable: 422,
}

function onError(error: Error, c: Context) {
  if (error instanceof SetupError) return c.json({ error: error.code, item: error.item }, 422)
  if (error instanceof ChallengeZipError) return c.json({ error: error.code, files: error.files }, 400)
  if (error instanceof RecruitingError) return c.json({ error: error.code }, errorStatus[error.code])
  if (error instanceof z.ZodError || error instanceof SyntaxError)
    return c.json({ error: 'invalid_input' }, 400)
  if (error instanceof FileReaderBusy) return c.json({ error: 'busy' }, 503)
  if (error instanceof SandboxUnavailableError || error instanceof ModelGatewayError) {
    return c.json({ error: 'coding_unavailable' }, 503)
  }
  if (error instanceof AgentError) {
    if (error.status === 400) return c.json({ error: 'invalid_input' }, 400)
    if (error.status === 413) return c.json({ error: 'too_large' }, 413)
    console.error('recruiting coding agent failed', error.message)
    return c.json({ error: 'coding_unavailable' }, 502)
  }
  throw error
}

const agentKeySchema = z.string().refine((key) => isAgentKey(key), { message: 'unknown agent' })
const agentScopeSchema = z
  .union([z.literal(MAIN_AGENT), agentKeySchema])
  .optional()
  .transform((key) => key ?? MAIN_AGENT)
const agentNameSchema = z
  .string()
  .transform((name) => name.replace(/\p{Cc}/gu, '').trim())
  .pipe(z.string().min(1).max(40))
const pathSchema = z.string().trim().min(1).max(300)
const CHALLENGE_STATUSES: ChallengeStatus[] = ['draft', 'checking', 'error', 'active']
const challengeStatusSchema = z
  .string()
  .transform((value) => (value === 'all' ? CHALLENGE_STATUSES : value.split(',')))
  .pipe(
    z
      .array(z.enum(['draft', 'checking', 'error', 'active', 'archived']))
      .min(1)
      .max(5),
  )
const planSchema = z.object({
  challengeIds: z
    .array(z.uuid())
    .min(1)
    .max(10)
    .refine((ids) => new Set(ids).size === ids.length, { message: 'a challenge appears twice' }),
  minutes: z.number().int().min(10).max(600),
  locale: codingLocaleSchema.default('pt'),
  scheduledAt: z.iso.datetime().nullable().default(null),
  format: z.enum(CODING_FORMATS).default('home'),
  model: z.enum(CODING_MODELS).nullable().default(null),
  budgetUsd: z.number().min(0.5).max(100).multipleOf(0.01).nullable().default(null),
})
const invitePreviewSchema = z.object({ applicationId: z.uuid(), plan: planSchema })
const invitesSchema = z.object({
  applicationIds: z
    .array(z.uuid())
    .min(1)
    .max(MAX_INVITES)
    .refine((ids) => new Set(ids).size === ids.length, { message: 'a candidate appears twice' }),
  plan: planSchema,
  byEmail: z.boolean().default(false),
})
const extendSchema = z.object({ minutes: z.number().int().min(5).max(60) })
const messageSchema = z.object({ text: z.string().trim().min(1).max(2_000) })
const noteSchema = z.object({
  text: z.string().trim().min(1).max(4_000),
  atSeconds: z.number().int().min(0),
})
const fileSchema = z.object({ content: z.string().max(1_000_000) })
const pastedSkillSchema = z.object({
  name: z.string().trim().max(200).nullable().default(null),
  content: z.string().max(1_000_000),
})
const reviewSchema = z.object({
  criteria: z
    .array(z.object({ label: z.string().trim().min(1).max(200), score: z.number().min(0).max(10) }))
    .max(30)
    .default([]),
  traps: z
    .array(z.object({ label: z.string().trim().min(1).max(200), caught: z.boolean() }))
    .max(20)
    .default([]),
  comment: z
    .string()
    .trim()
    .max(10_000)
    .nullable()
    .default(null)
    .transform((value) => value || null),
})
const decisionSchema = z.object({
  decision: z.enum(['advance', 'talk', 'reject']),
  note: z
    .string()
    .trim()
    .max(2_000)
    .nullable()
    .default(null)
    .transform((value) => value || null),
})

const pasteSchema = z.object({
  source: z.enum(['editor', 'terminal']),
  path: pathSchema.nullable().default(null),
  chars: z.number().int().min(LONG_PASTE_CHARS).max(10_000_000),
})

const prepStepSchema = z.object({ mark: z.enum(prepMarks) })
const prepSectionSchema = z.object({ section: z.string().trim().min(1).max(160), read: z.boolean() })

const workEventSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('file_open'), path: pathSchema }),
  z.object({ kind: z.literal('browse'), address: z.string().trim().min(1).max(500) }),
])

const INLINE_TYPES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  bmp: 'image/bmp',
  ico: 'image/x-icon',
  svg: 'image/svg+xml',
}

export function rawHeaders(path: string, download: boolean): Record<string, string> {
  const name = path.split('/').at(-1) ?? 'file'
  const type = INLINE_TYPES[name.split('.').at(-1)?.toLowerCase() ?? '']
  const inline = type !== undefined && !download
  return {
    'content-type': inline ? type : 'application/octet-stream',
    'content-disposition': `${inline ? 'inline' : 'attachment'}; filename="${name.replace(/[^\w.-]/g, '_')}"`,
    'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox",
    'x-content-type-options': 'nosniff',
    'cache-control': 'private, no-store',
  }
}

async function sendRaw(c: Context, agent: AgentClient, path: string) {
  const file = await agent.readFile(path, true)
  if (!file) return c.json({ error: 'not_found' }, 404)
  if (!file.bytes) return c.json({ error: 'too_large' }, 413)
  return c.body(new Uint8Array(file.bytes), 200, rawHeaders(path, c.req.query('download') === '1'))
}

export function createCodingPublicRoutes(coding: CodingService): Hono {
  const api = new Hono()
  const jsonLimit = bodyLimit({ maxSize: 1_200_000 })
  const zipLimit = bodyLimit({ maxSize: SETUP_LIMITS.zipBytes + 64 * 1024 })
  api.use('*', (c, next) => (c.req.path.endsWith('/setup/zip') ? zipLimit : jsonLimit)(c, next))
  api.onError(onError)
  const keyOf = (c: Context) => browserKeyIn(c.req.header('cookie'))
  api.use('/:token/*', async (c, next) => {
    const token = c.req.param('token')
    if (!c.req.path.endsWith(`/${token}`)) await coding.guardBrowser(token, keyOf(c))
    return next()
  })
  api.get('/:token', async (c) => {
    const token = c.req.param('token')
    const known = keyOf(c)
    const key = known ?? newBrowserKey()
    await coding.enterBrowser(token, key)
    const overview = await coding.overview(token)
    if (!known)
      setCookie(c, BROWSER_COOKIE, key, {
        httpOnly: true,
        secure: coding.secure,
        sameSite: 'Strict',
        path: browserCookiePath(token),
        maxAge: BROWSER_COOKIE_SECONDS,
      })
    return c.json(overview)
  })
  api.post('/:token/consent', async (c) => {
    await coding.consent(c.req.param('token'))
    return c.json({ consented: true })
  })
  api.get('/:token/setup', async (c) => c.json(await coding.candidateSetup(c.req.param('token'))))
  api.post('/:token/setup/zip', async (c) => {
    const token = c.req.param('token')
    await coding.assertSetupOpen(token)
    const name = z.string().max(200).default('skill.zip').parse(c.req.query('name'))
    const bytes = new Uint8Array(await c.req.arrayBuffer())
    if (bytes.byteLength > SETUP_LIMITS.zipBytes) throw new SetupError('zip_too_large')
    const zip = await readIsolated('skills', bytes).catch((error: unknown) => {
      if (!(error instanceof FileUnreadable)) throw error
      const code = setupErrorCodes.find((known) => known === error.code) ?? 'zip_invalid'
      throw new SetupError(code, error.files[0] ?? null)
    })
    const skills = nameFromArchive(zip, name)
    const setup = await coding.changeSetup(token, 'skills', (before) => withSkills(before, skills))
    return c.json({ ...setup, skipped: zip.skipped.slice(0, 200) })
  })
  api.post('/:token/setup/skills', async (c) => {
    const { name, content } = pastedSkillSchema.parse(await c.req.json())
    const skill = pastedSkill(content, name)
    return c.json(
      await coding.changeSetup(c.req.param('token'), 'skills', (before) => withSkills(before, [skill])),
    )
  })
  api.delete('/:token/setup/skills/:name', async (c) => {
    const name = skillNameSchema.parse(c.req.param('name'))
    return c.json(
      await coding.changeSetup(
        c.req.param('token'),
        'skills',
        (before) => ({ ...before, skills: before.skills.filter((skill) => skill.name !== name) }),
        false,
      ),
    )
  })
  api.put('/:token/setup/claude-md', async (c) => {
    const { content } = fileSchema.parse(await c.req.json())
    const claudeMd = checkClaudeMd(content)
    return c.json(
      await coding.changeSetup(
        c.req.param('token'),
        'claudeMd',
        (before) => ({ ...before, claudeMd }),
        claudeMd !== null,
      ),
    )
  })
  api.post('/:token/setup/mcp', async (c) => {
    const servers = pastedMcpServers(fileSchema.parse(await c.req.json()).content, coding.remoteMcp)
    return c.json(
      await coding.changeSetup(c.req.param('token'), 'mcpServers', (before) =>
        withMcpServers(before, servers),
      ),
    )
  })
  api.delete('/:token/setup/mcp/:name', async (c) => {
    const name = mcpNameSchema.parse(c.req.param('name'))
    return c.json(
      await coding.changeSetup(
        c.req.param('token'),
        'mcpServers',
        (before) => ({ ...before, mcpServers: before.mcpServers.filter((server) => server.name !== name) }),
        false,
      ),
    )
  })
  api.put('/:token/prep', async (c) => {
    const { section, read } = prepSectionSchema.parse(await c.req.json())
    return c.json({ read: await coding.markPrepSection(c.req.param('token'), section, read) })
  })
  api.put('/:token/prep/steps', async (c) => {
    const { mark } = prepStepSchema.parse(await c.req.json())
    return c.json({ steps: await coding.markPrepStep(c.req.param('token'), mark) })
  })
  api.post('/:token/start', async (c) =>
    c.json({ attempt: await coding.start(c.req.param('token'), keyOf(c)) }, 202),
  )
  api.post('/:token/practice', async (c) =>
    c.json({ attempt: await coding.startPractice(c.req.param('token'), keyOf(c)) }, 202),
  )
  api.post('/:token/practice/end', async (c) =>
    c.json({ attempt: await coding.endPractice(c.req.param('token')) }),
  )
  api.post('/:token/submit', async (c) => c.json({ attempt: await coding.submit(c.req.param('token')) }))
  api.post('/:token/paste', async (c) => {
    await coding.paste(c.req.param('token'), pasteSchema.parse(await c.req.json()))
    return c.json({ logged: true })
  })
  api.get('/:token/files', async (c) => {
    const { agent } = await coding.running(c.req.param('token'))
    return c.json({ files: await agent.files() })
  })
  api.get('/:token/file', async (c) => {
    const path = pathSchema.parse(c.req.query('path'))
    const file = await coding.readWorkspaceFile(c.req.param('token'), path)
    if (!file) return c.json({ error: 'not_found' }, 404)
    return c.json(file)
  })
  api.get('/:token/raw', async (c) => {
    const path = pathSchema.parse(c.req.query('path'))
    return sendRaw(c, (await coding.running(c.req.param('token'))).agent, path)
  })
  api.get('/:token/changes', async (c) =>
    c.json({
      diff: await coding.candidateChanges(c.req.param('token'), agentScopeSchema.parse(c.req.query('agent'))),
    }),
  )
  api.get('/:token/agents', async (c) => {
    const { session, agent } = await coding.running(c.req.param('token'))
    return c.json({ agents: await coding.agents.list(session, agent), max: MAX_AGENTS })
  })
  api.post('/:token/agents', async (c) => {
    const { name } = z.object({ name: agentNameSchema.optional() }).parse(await c.req.json())
    const { session, agent } = await coding.running(c.req.param('token'))
    const { key } = await coding.agents.create(session, agent, name ?? null)
    return c.json({ key }, 201)
  })
  api.patch('/:token/agents/:key', async (c) => {
    const { name } = z.object({ name: agentNameSchema }).parse(await c.req.json())
    const { session } = await coding.running(c.req.param('token'))
    await coding.agents.rename(session, agentKeySchema.parse(c.req.param('key')), name)
    return c.json({ renamed: true })
  })
  api.post('/:token/agents/:key/merge', async (c) => {
    const { session, agent } = await coding.running(c.req.param('token'))
    return c.json(await coding.agents.merge(session, agent, agentKeySchema.parse(c.req.param('key'))))
  })
  api.delete('/:token/agents/:key', async (c) => {
    const { session, agent } = await coding.running(c.req.param('token'))
    await coding.agents.close(session, agent, agentKeySchema.parse(c.req.param('key')))
    return c.json({ closed: true })
  })
  api.post('/:token/tests', async (c) => c.json(await coding.runVisibleTests(c.req.param('token'))))
  api.post('/:token/events', async (c) => {
    const { kind, ...data } = workEventSchema.parse(await c.req.json())
    await coding.workEvent(c.req.param('token'), kind, data)
    return c.json({ logged: true })
  })
  api.put('/:token/file', async (c) => {
    const path = pathSchema.parse(c.req.query('path'))
    const { content } = fileSchema.parse(await c.req.json())
    await coding.saveFile(c.req.param('token'), path, content)
    return c.json({ saved: true })
  })
  return api
}

const WATCHED_PATH = /\/sessions\/([0-9a-f-]{36})(?:\/(?:agents|changes|files|file|raw|browser))?$/

export function createCodingPeopleRoutes(
  coding: CodingService,
  store: CodingStore,
  invites: CodingInvites,
): Hono<AuthEnv> {
  const api = new Hono<AuthEnv>()
  const jsonLimit = bodyLimit({ maxSize: 8 * 1024 * 1024 })
  const zipLimit = bodyLimit({ maxSize: CHALLENGE_ZIP_BYTES + 64 * 1024 })
  api.use('*', (c, next) => (c.req.path.endsWith('/challenges/import') ? zipLimit : jsonLimit)(c, next))
  api.onError(onError)
  api.use('*', async (c, next) => {
    const viewer = c.get('viewer')
    if (isPeopleTeam(viewer)) return next()
    const watched = c.req.method === 'GET' ? WATCHED_PATH.exec(c.req.path)?.[1] : undefined
    if (!watched) return c.json({ error: 'forbidden' }, 403)
    if (!(await coding.canWatch(viewer, watched))) return c.json({ error: 'not_found' }, 404)
    return next()
  })
  const did = (c: Context<AuthEnv>, action: CodingAction, target: string | null = null) =>
    store.activity.record(c.get('viewer').personId, action, target)
  api.get('/challenges', async (c) => {
    const statuses = challengeStatusSchema.parse(c.req.query('status') ?? 'active')
    return c.json({ challenges: await store.listChallenges(statuses) })
  })
  api.post('/challenges/import', async (c) => {
    const bytes = new Uint8Array(await c.req.arrayBuffer())
    if (bytes.byteLength > CHALLENGE_ZIP_BYTES) throw new ChallengeZipError('too_large')
    const imported = await readIsolated('challenge', bytes).catch((error: unknown) => {
      if (!(error instanceof FileUnreadable)) throw error
      const code = challengeZipErrorCodes.find((known) => known === error.code) ?? 'invalid'
      throw new ChallengeZipError(code, error.files)
    })
    const challenge = await store.addChallenge(imported.input, {
      status: 'draft',
      referenceFiles: imported.referenceFiles,
    })
    const checked = coding.checker.enabled ? await coding.checker.start(challenge.id) : challenge
    await did(c, 'challenge_imported', challenge.title)
    return c.json({ challenge: checked, ignored: imported.ignored.slice(0, 200) }, 201)
  })
  api.post('/challenges/:id/check', async (c) => {
    const id = z.uuid().parse(c.req.param('id'))
    return c.json({ challenge: await coding.checker.start(id) })
  })
  api.post('/challenges/:id/publish', async (c) => {
    const id = z.uuid().parse(c.req.param('id'))
    const challenge = await store.challenge(id)
    if (!challenge) return c.json({ error: 'not_found' }, 404)
    const checked = canPublish(challenge.checkReport?.items ?? [])
    if (challenge.status !== 'draft' || !checked) return c.json({ error: 'not_checked' }, 409)
    if (!(await store.setChallengeStatus(id, 'active', ['draft'])))
      return c.json({ error: 'not_checked' }, 409)
    await did(c, 'challenge_published', challenge.title)
    return c.json({ challenge: await store.challenge(id) })
  })
  api.post('/challenges', async (c) => {
    const input = challengeInputSchema.parse(await c.req.json())
    const challenge = await store.addChallenge(input)
    await did(c, 'challenge_added', challenge.title)
    return c.json({ challenge }, 201)
  })
  api.get('/challenges/:id', async (c) => {
    const challenge = await store.challenge(z.uuid().parse(c.req.param('id')))
    if (!challenge) return c.json({ error: 'not_found' }, 404)
    return c.json({ challenge })
  })
  api.put('/challenges/:id', async (c) => {
    const id = z.uuid().parse(c.req.param('id'))
    const settings = challengeSettingsSchema.parse(await c.req.json())
    const challenge = await store.challenge(id)
    if (!challenge) return c.json({ error: 'not_found' }, 404)
    const recheck = JSON.stringify(settings.checks) !== JSON.stringify(challenge.checks)
    if (!(await store.updateChallenge(id, settings, recheck))) return c.json({ error: 'published' }, 409)
    await did(c, 'challenge_changed', settings.title)
    return c.json({ challenge: await store.challenge(id) })
  })
  api.post('/challenges/:id/unpublish', async (c) => {
    const id = z.uuid().parse(c.req.param('id'))
    if (!(await store.setChallengeStatus(id, 'draft', ['active'])))
      return c.json({ error: 'not_published' }, 409)
    const challenge = await store.challenge(id)
    await did(c, 'challenge_unpublished', challenge?.title ?? null)
    return c.json({ challenge })
  })
  api.delete('/challenges/:id', async (c) => {
    const id = z.uuid().parse(c.req.param('id'))
    if (!(await store.setChallengeStatus(id, 'archived'))) return c.json({ error: 'not_found' }, 404)
    await did(c, 'challenge_archived', (await store.challenge(id))?.title ?? null)
    return c.json({ archived: true })
  })
  api.get('/prep', async (c) => c.json({ kit: await store.prepKit(), standard: DEFAULT_PREP_KIT }))
  api.get('/environment', async (c) => c.json(await coding.environment()))
  api.get('/activity', async (c) => c.json({ entries: await store.activity.list() }))
  api.put('/prep', async (c) => {
    const kit = prepKitSchema.parse(await c.req.json())
    if (kit.practice.enabled && kit.practice.mode === 'challenge') {
      const challenge = kit.practice.challengeId ? await store.challenge(kit.practice.challengeId) : undefined
      if (challenge?.status !== 'active') return c.json({ error: 'practice_challenge' }, 422)
    }
    const saved = await store.savePrepKit(kit, c.get('viewer').personId)
    await did(c, 'kit_saved')
    return c.json({ kit: saved, standard: DEFAULT_PREP_KIT })
  })
  api.get('/spend', async (c) => c.json({ spentUsd: await coding.spentThisMonth() }))
  api.get('/sessions/:id/setup', async (c) => {
    const id = z.uuid().parse(c.req.param('id'))
    return c.json({ setup: await coding.broughtSetup(id, viewerReader(c.get('viewer'), 'trial_review')) })
  })
  api.get('/board', async (c) => c.json(await coding.board(c.get('viewer').personId)))
  api.get('/live', async (c) => c.json({ attempts: await coding.liveAttempts() }))
  api.get('/sessions/:id', async (c) => {
    const id = z.uuid().parse(c.req.param('id'))
    const viewer = c.get('viewer')
    return c.json(await coding.liveFor(viewer, id, viewerReader(viewer, 'trial_review')))
  })
  api.post('/sessions/:id/extend', async (c) => {
    const id = z.uuid().parse(c.req.param('id'))
    const { minutes } = extendSchema.parse(await c.req.json())
    return c.json({ attempt: await coding.extend(id, minutes, c.get('viewer').personId) })
  })
  api.post('/sessions/:id/cut-ai', async (c) => {
    const id = z.uuid().parse(c.req.param('id'))
    return c.json({ attempt: await coding.cutAi(id, c.get('viewer').personId) })
  })
  api.post('/sessions/:id/release-browser', async (c) => {
    const id = z.uuid().parse(c.req.param('id'))
    return c.json({ attempt: await coding.releaseBrowser(id, c.get('viewer').personId) })
  })
  api.post('/sessions/:id/end', async (c) => {
    const id = z.uuid().parse(c.req.param('id'))
    return c.json({ attempt: await coding.end(id, c.get('viewer').personId) })
  })
  api.post('/sessions/:id/messages', async (c) => {
    const id = z.uuid().parse(c.req.param('id'))
    const { text } = messageSchema.parse(await c.req.json())
    await coding.sendMessage(id, text, c.get('viewer').personId)
    return c.json({ saved: true }, 201)
  })
  api.post('/sessions/:id/notes', async (c) => {
    const id = z.uuid().parse(c.req.param('id'))
    const { text, atSeconds } = noteSchema.parse(await c.req.json())
    await coding.addNote(id, text, atSeconds, c.get('viewer').personId)
    return c.json({ saved: true }, 201)
  })
  api.get('/sessions/:id/changes', async (c) => {
    const id = z.uuid().parse(c.req.param('id'))
    return c.json({ diff: await coding.changes(id, agentScopeSchema.parse(c.req.query('agent'))) })
  })
  api.get('/sessions/:id/agents', async (c) => {
    const id = z.uuid().parse(c.req.param('id'))
    return c.json({ agents: await coding.liveAgents(id) })
  })
  api.get('/sessions/:id/files', async (c) => {
    const { agent } = await coding.watch(z.uuid().parse(c.req.param('id')))
    return c.json({ files: await agent.files() })
  })
  api.get('/sessions/:id/file', async (c) => {
    const path = pathSchema.parse(c.req.query('path'))
    const file = await coding.watchedFile(z.uuid().parse(c.req.param('id')), path)
    if (!file) return c.json({ error: 'not_found' }, 404)
    return c.json(file)
  })
  api.get('/sessions/:id/raw', async (c) => {
    const path = pathSchema.parse(c.req.query('path'))
    return sendRaw(c, (await coding.watch(z.uuid().parse(c.req.param('id')))).agent, path)
  })
  api.get('/sessions/:id/browser', async (c) => {
    const id = z.uuid().parse(c.req.param('id'))
    const shot = await coding.browser(id)
    if (!shot) return c.json({ error: 'no_browser' }, 404)
    return c.json(shot)
  })
  api.put('/sessions/:id/review', async (c) => {
    const id = z.uuid().parse(c.req.param('id'))
    const input = reviewSchema.parse(await c.req.json())
    const viewer = c.get('viewer')
    return c.json(await coding.saveReview(id, viewer.personId, input, viewerReader(viewer, 'trial_review')))
  })
  api.post('/sessions/:id/decision', async (c) => {
    const id = z.uuid().parse(c.req.param('id'))
    const { decision, note } = decisionSchema.parse(await c.req.json())
    return c.json(await coding.decide(id, c.get('viewer'), decision, note))
  })

  api.post('/sessions/:id/defense', async (c) => {
    const id = z.uuid().parse(c.req.param('id'))
    return c.json({
      defense: await coding.generateDefense(id, viewerReader(c.get('viewer'), 'trial_review')),
    })
  })
  api.get('/sessions/:id/recording', async (c) => {
    const id = z.uuid().parse(c.req.param('id'))
    const recording = await coding.recording(
      id,
      viewerReader(c.get('viewer'), 'trial_review'),
      agentScopeSchema.parse(c.req.query('agent')),
    )
    return c.body(recording, 200, { 'content-type': 'application/x-asciicast', 'cache-control': 'no-store' })
  })
  api.get('/invites/people', async (c) => c.json({ people: await invites.people() }))
  api.post('/invites/preview', async (c) => {
    const { applicationId, plan } = invitePreviewSchema.parse(await c.req.json())
    return c.json(await invites.preview(c.get('viewer'), applicationId, plan))
  })
  api.post('/invites', async (c) => {
    const { applicationIds, plan, byEmail } = invitesSchema.parse(await c.req.json())
    return c.json({ results: await invites.invite(c.get('viewer'), applicationIds, plan, byEmail) }, 201)
  })
  api.get('/trials/:id/plan', async (c) => {
    const id = z.uuid().parse(c.req.param('id'))
    return c.json({ plan: await coding.setupOf(id) })
  })
  api.get('/plans', async (c) => c.json({ plans: await coding.recentPlans() }))
  api.put('/trials/:id/plan', async (c) => {
    const id = z.uuid().parse(c.req.param('id'))
    return c.json({ plan: await coding.setPlan(id, planSchema.parse(await c.req.json())) })
  })
  api.get('/trials/:id', async (c) => {
    const id = z.uuid().parse(c.req.param('id'))
    const reader = viewerReader(c.get('viewer'), 'trial_review')
    return c.json({ attempts: await coding.review(id, reader), prep: await coding.prepReport(id, reader) })
  })
  return api
}
