import type { AgentActionLog } from '../agents/actions.js'
import type { ModelGateway } from '../agents/gateway.js'
import type { CoreStore } from '../core/store.js'
import type { FlowEngine } from '../flows/engine.js'
import type { Calendar } from '../recruiting/ports.js'
import { createOffboardingApi } from './api.js'
import { CutoffRunner } from './cutoff.js'
import { MailRoutes } from './mail-route.js'
import { type AccessState, OffboardingService, type RoleHolders, type TechBotAccess } from './service.js'

export type OffboardingModuleDeps = {
  roles?: RoleHolders
  engine: FlowEngine
  core: CoreStore
  gateway: ModelGateway
  actions: AgentActionLog
  calendar: Calendar
  access?: AccessState
  techBot?: TechBotAccess
  timeZone?: string
  maxWorkedNoticeDays?: number
  notify?: (personId: string, text: string) => Promise<unknown>
  baseUrl?: string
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
  })
  service.attachMail(mail)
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
      })
    : null
  if (cutoff) service.attachCutoff(cutoff)
  return { service, cutoff, mail, linkTo, routes: createOffboardingApi(service, mail) }
}

export type OffboardingModule = ReturnType<typeof createOffboardingModule>
