import { Hono } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { z } from 'zod'
import type { AuthEnv } from '../auth/middleware.js'
import { FlowError } from '../flows/engine.js'
import { isPeopleTeam } from '../flows/policy.js'
import { ExitEmailError, type ExitEmailErrorCode, type ExitEmails, emailApprovalSchema } from './emails.js'
import type { ExitDesk } from './exit-desk.js'
import type { LeaverFilesDesk } from './files.js'
import type { MailRoutes } from './mail-route.js'
import { cutSystemSchema, exitPatchSchema, filesChoiceSchema, manyRequestSchema } from './model.js'
import type { NumbersDesk } from './numbers.js'
import { periodSchema } from './numbers-model.js'
import type { OldReasonsDesk } from './old-reasons.js'
import { mergeInputSchema, undoInputSchema } from './old-reasons-model.js'
import { DuplicateReason } from './reasons.js'
import { type ExitRegister, RegisterError } from './register.js'
import {
  contactSchema,
  exitSettingsSchema,
  newReasonSchema,
  ownAskSchema,
  type RegisterErrorCode,
  reasonPatchSchema,
} from './register-model.js'
import { scriptExampleInputSchema } from './script-guide.js'
import { OffboardingError, type OffboardingService } from './service.js'
import { type TalkDesk, TalkError } from './talk.js'
import { type TalkErrorCode, talkInputSchema } from './talk-model.js'

const statusOf: Record<OffboardingError['code'] | FlowError['code'], ContentfulStatusCode> = {
  not_found: 404,
  forbidden: 403,
  invalid_state: 409,
  invalid_input: 422,
  no_template: 409,
  unknown_action: 422,
  agents_off: 503,
  agent_unavailable: 503,
}

const registerStatus: Record<RegisterErrorCode, ContentfulStatusCode> = {
  work_email: 422,
  past_day: 422,
  unknown_reason: 422,
  already_asked: 409,
  handled: 409,
  closed: 409,
}

const emailStatus: Record<ExitEmailErrorCode, ContentfulStatusCode> = {
  contact_missing: 409,
  mailbox_missing: 409,
  unfinished: 422,
}

const talkStatus: Record<TalkErrorCode, ContentfulStatusCode> = {
  future_day: 422,
  unknown_reason: 422,
  unknown_host: 422,
  not_voluntary: 409,
}

export function createOffboardingApi({
  service,
  register,
  emails,
  talks,
  numbers,
  oldReasons,
  mail,
  files,
  exits,
}: {
  service: OffboardingService
  register: ExitRegister
  emails: ExitEmails
  talks: TalkDesk
  numbers: NumbersDesk
  oldReasons: OldReasonsDesk
  mail: MailRoutes
  files: LeaverFilesDesk | null
  exits: ExitDesk | null
}): Hono<AuthEnv> {
  const api = new Hono<AuthEnv>()
  api.onError((error, c) => {
    if (error instanceof OffboardingError) return c.json({ error: error.code }, statusOf[error.code])
    if (error instanceof FlowError) return c.json({ error: error.code }, statusOf[error.code])
    if (error instanceof RegisterError) return c.json({ error: error.code }, registerStatus[error.code])
    if (error instanceof ExitEmailError) return c.json({ error: error.code }, emailStatus[error.code])
    if (error instanceof TalkError) return c.json({ error: error.code }, talkStatus[error.code])
    if (error instanceof DuplicateReason)
      return c.json({ error: 'duplicate_name', archived: error.archived }, 409)
    if (error instanceof z.ZodError) return c.json({ error: 'invalid_input' }, 422)
    throw error
  })
  api.post('/requests', async (c) => {
    const input = manyRequestSchema.parse(await c.req.json().catch(() => null))
    return c.json(await service.requestMany(c.get('viewer'), input), 201)
  })
  api.get('/mine/door', async (c) => c.json(await register.door(c.get('viewer').personId)))
  api.get('/mine', async (c) => c.json(await register.mine(c.get('viewer'))))
  api.post('/mine', async (c) => {
    const input = ownAskSchema.parse(await c.req.json().catch(() => null))
    return c.json(await register.ask(c.get('viewer'), input), 201)
  })
  api.post('/mine/cancel', async (c) => c.json(await register.cancel(c.get('viewer'))))
  api.get('/expected', async (c) => c.json({ days: await register.expectedDays(c.get('viewer')) }))
  api.use('/settings', async (c, next) => {
    if (!isPeopleTeam(c.get('viewer'))) return c.json({ error: 'forbidden' }, 403)
    return next()
  })
  api.get('/settings', async (c) => c.json(await register.settings(c.get('viewer'))))
  api.put('/settings', async (c) => {
    const input = exitSettingsSchema.parse(await c.req.json().catch(() => null))
    return c.json(await register.changeSettings(c.get('viewer'), input))
  })
  api.get('/numbers', async (c) => {
    const period = periodSchema.optional().parse(c.req.query('period') || undefined)
    return c.json(await numbers.of(c.get('viewer'), period))
  })
  api.get('/old-reasons', async (c) => c.json(await oldReasons.page(c.get('viewer'))))
  api.post('/old-reasons/merge', async (c) => {
    const { pairs } = mergeInputSchema.parse(await c.req.json().catch(() => null))
    return c.json(await oldReasons.merge(c.get('viewer'), pairs))
  })
  api.post('/old-reasons/undo', async (c) => {
    const { key } = undoInputSchema.parse(await c.req.json().catch(() => null))
    return c.json(await oldReasons.undo(c.get('viewer'), key))
  })
  api.use('/reasons/*', async (c, next) => {
    if (!isPeopleTeam(c.get('viewer'))) return c.json({ error: 'forbidden' }, 403)
    return next()
  })
  api.get('/reasons', async (c) => c.json({ reasons: await register.reasons.list() }))
  api.post('/reasons', async (c) => {
    const input = newReasonSchema.parse(await c.req.json().catch(() => null))
    return c.json(await register.reasons.create(input, c.get('viewer').personId), 201)
  })
  api.put('/reasons/:id', async (c) => {
    const id = z.uuid().parse(c.req.param('id'))
    const patch = reasonPatchSchema.parse(await c.req.json().catch(() => null))
    const reason = await register.reasons.change(id, patch, c.get('viewer').personId)
    return reason ? c.json(reason) : c.json({ error: 'not_found' }, 404)
  })
  api.post('/script/example', async (c) => {
    const input = scriptExampleInputSchema.parse(await c.req.json().catch(() => null))
    return c.json(await service.exampleScript(c.get('viewer'), input))
  })
  api.put('/:requestId/contact', async (c) => {
    const { email } = contactSchema.parse(await c.req.json().catch(() => null))
    const requestId = c.req.param('requestId')
    await service.confirmContact(c.get('viewer'), requestId, email)
    return c.json(await service.page(c.get('viewer'), requestId))
  })
  api.get('/:requestId', async (c) => c.json(await service.page(c.get('viewer'), c.req.param('requestId'))))
  api.put('/:requestId/exit', async (c) => {
    const patch = exitPatchSchema.parse(await c.req.json().catch(() => null))
    const requestId = c.req.param('requestId')
    await service.correct(c.get('viewer'), requestId, patch)
    return c.json(await service.page(c.get('viewer'), requestId))
  })
  api.post('/:requestId/emails/:key/approve', async (c) => {
    const input = emailApprovalSchema.parse(await c.req.json().catch(() => ({})))
    await emails.approve(c.get('viewer'), c.req.param('requestId'), c.req.param('key'), input)
    return c.json({ ok: true })
  })
  api.get('/:requestId/talk', async (c) =>
    c.json(await talks.page(c.get('viewer'), c.req.param('requestId'))),
  )
  api.put('/:requestId/talk', async (c) => {
    const input = talkInputSchema.parse(await c.req.json().catch(() => null))
    return c.json(await talks.record(c.get('viewer'), c.req.param('requestId'), input))
  })
  api.post('/:requestId/cutoff/:system/retry', async (c) => {
    const system = cutSystemSchema.parse(c.req.param('system'))
    await service.retryCut(c.get('viewer'), c.req.param('requestId'), system)
    return c.json({ ok: true })
  })
  api.post('/:requestId/cutoff/:system/done', async (c) => {
    const system = cutSystemSchema.parse(c.req.param('system'))
    await service.finishCut(c.get('viewer'), c.req.param('requestId'), system)
    return c.json({ ok: true })
  })
  api.post('/:requestId/approval/renew', async (c) => {
    if (!exits) throw new FlowError('not_found', 'the exit service is off')
    await exits.renew(c.get('viewer'), c.req.param('requestId'))
    return c.json({ ok: true })
  })
  api.put('/:requestId/mail', async (c) => {
    const { to } = z.object({ to: z.uuid().nullable() }).parse(await c.req.json().catch(() => null))
    const requestId = c.req.param('requestId')
    const route = await mail.choose(c.get('viewer'), requestId, to)
    await exits?.sync(requestId).catch((error: unknown) => {
      console.error('exit not opened', error instanceof Error ? error.message : error)
    })
    return c.json(route)
  })
  api.post('/:requestId/mail/confirm', async (c) =>
    c.json(await mail.confirm(c.get('viewer'), c.req.param('requestId'))),
  )
  api.post('/:requestId/mail/done', async (c) =>
    c.json(await mail.markDone(c.get('viewer'), c.req.param('requestId'))),
  )
  const desk = () => {
    if (!files) throw new FlowError('not_found', 'the files of who left are off')
    return files
  }
  api.get('/:requestId/files', async (c) =>
    c.json(await desk().view(c.get('viewer'), c.req.param('requestId'))),
  )
  api.put('/:requestId/files', async (c) => {
    const choice = filesChoiceSchema.parse(await c.req.json().catch(() => null))
    await desk().choose(c.get('viewer'), c.req.param('requestId'), choice)
    return c.json({ ok: true })
  })
  api.post('/:requestId/files/saved', async (c) => {
    await desk().markSaved(c.get('viewer'), c.req.param('requestId'))
    return c.json({ ok: true })
  })
  return api
}
