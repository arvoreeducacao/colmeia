import type { AgentActionLog } from '../agents/actions.js'
import type { ModelGateway } from '../agents/gateway.js'
import type { CoreStore } from '../core/store.js'
import type { Pool } from '../db/pool.js'
import type { FlowEngine } from '../flows/engine.js'
import type { Calendar } from '../recruiting/ports.js'
import type { FieldVault } from '../security/vault.js'
import { createOffboardingApi } from './api.js'
import { ExitAsks } from './asks.js'
import { CutoffRunner } from './cutoff.js'
import { ExitEmails, type PersonalMail } from './emails.js'
import { ExitDesk, type ExitPowers } from './exit-desk.js'
import { type FilesUsage, LeaverFilesDesk } from './files.js'
import { MailRoutes } from './mail-route.js'
import { filesAreSettled, mailIsRouted } from './model.js'
import { NumbersDesk } from './numbers.js'
import { OldReasonsDesk } from './old-reasons.js'
import { ExitReasons } from './reasons.js'
import { ExitRegister } from './register.js'
import { AskReminder } from './reminder.js'
import { type AccessState, OffboardingService, type RoleHolders, type TechBotAccess } from './service.js'
import { ExitTalks, TalkDesk } from './talk.js'

export type OffboardingModuleDeps = {
  pool: Pool
  vault: FieldVault
  roles?: RoleHolders
  engine: FlowEngine
  core: CoreStore
  gateway: ModelGateway
  actions: AgentActionLog
  calendar: Calendar
  access?: AccessState
  techBot?: TechBotAccess
  files?: FilesUsage
  exits?: ExitPowers
  personalMail?: PersonalMail
  timeZone?: string
  maxWorkedNoticeDays?: number
  notify?: (personId: string, text: string) => Promise<unknown>
  baseUrl?: string
  contractType?: (personId: string) => Promise<string | null>
  asked?: () => void
  daysOff?: () => Promise<string[]>
  now?: () => Date
}

export function createOffboardingModule(deps: OffboardingModuleDeps) {
  const service = new OffboardingService(deps)
  deps.engine.registerAgent(service.agent())
  const { access, roles, baseUrl } = deps
  const peopleTeam = roles ? () => roles.holders('people_team') : undefined
  const linkTo = baseUrl ? (requestId: string) => `${baseUrl}/offboardings/${requestId}` : undefined
  const mail = new MailRoutes({
    engine: deps.engine,
    core: deps.core,
    peopleTeam,
    notify: deps.notify,
    linkTo,
    now: deps.now,
    confirmedElsewhere: deps.exits !== undefined,
  })
  service.attachMail(mail)
  const asks = new ExitAsks(deps.pool, deps.vault)
  const emails = new ExitEmails({
    engine: deps.engine,
    core: deps.core,
    asks,
    mail: deps.personalMail,
    timeZone: service.timeZone,
  })
  const reasons = new ExitReasons(deps.pool)
  const records = new ExitTalks(deps.pool, deps.vault)
  const talks = new TalkDesk({
    engine: deps.engine,
    core: deps.core,
    talks: records,
    asks,
    reasons,
    peopleTeam,
    timeZone: service.timeZone,
    now: deps.now,
  })
  const numbers = new NumbersDesk({
    engine: deps.engine,
    core: deps.core,
    talks: records,
    reasons,
    timeZone: service.timeZone,
    now: deps.now,
  })
  const oldReasons = new OldReasonsDesk({ core: deps.core, reasons })
  deps.engine.addActions('offboarding', [emails.action(), talks.action()])
  const register = new ExitRegister({
    engine: deps.engine,
    core: deps.core,
    asks,
    reasons,
    authorize: (viewer, personId) => service.subjectFor(viewer, personId),
    peopleTeam,
    notify: deps.notify,
    linkTo,
    asked: deps.asked,
    daysOff: deps.daysOff,
    timeZone: service.timeZone,
    now: deps.now,
  })
  service.attachRegister(register)
  const exits = deps.exits
    ? new ExitDesk({
        engine: deps.engine,
        core: deps.core,
        exits: deps.exits,
        mail,
        timeZone: service.timeZone,
        peopleTeam,
        notify: deps.notify,
        linkTo,
        now: deps.now,
      })
    : null
  if (exits) service.attachExits(exits)
  const usage = deps.files ?? exits?.usage()
  const files = usage
    ? new LeaverFilesDesk({
        engine: deps.engine,
        core: deps.core,
        usage,
        gateway: deps.gateway,
        actions: deps.actions,
        notify: deps.notify,
        peopleTeam,
        linkTo,
        now: deps.now,
      })
    : null
  if (files) service.attachFiles(files)
  const openBeforeDeletion = async (requestId: string): Promise<string[]> => {
    const [route, left, cut] = await Promise.all([
      mail.of(requestId),
      files?.of(requestId) ?? null,
      service.cutoffOf(requestId),
    ])
    if (!cut) return []
    const open: string[] = []
    if (!route) open.push('dizer quem recebe os e-mails')
    else if (!mailIsRouted(route)) open.push(`passar os e-mails para ${route.toName}`)
    if (files && !left?.chosenAt) open.push('escolher os arquivos do Drive que ficam')
    else if (left && !filesAreSettled(left)) open.push('guardar os arquivos escolhidos na pasta do time')
    return open
  }
  const cutoff = access
    ? new CutoffRunner({
        engine: deps.engine,
        core: deps.core,
        access,
        peopleTeam,
        notify: deps.notify,
        linkTo,
        now: deps.now,
        timeZone: service.timeZone,
        exits: exits ?? undefined,
      })
    : null
  if (cutoff) service.attachCutoff(cutoff)
  return {
    service,
    cutoff,
    mail,
    files,
    exits,
    register,
    reminder: new AskReminder(() => register.remind()),
    linkTo,
    ownPage: baseUrl ? `${baseUrl}/me/exit` : undefined,
    openBeforeDeletion,
    routes: createOffboardingApi({
      service,
      register,
      emails,
      talks,
      numbers,
      oldReasons,
      mail,
      files,
      exits,
    }),
  }
}

export type OffboardingModule = ReturnType<typeof createOffboardingModule>
