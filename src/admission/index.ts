import type { AgentActionLog } from '../agents/actions.js'
import type { ModelGateway } from '../agents/gateway.js'
import type { CoreStore } from '../core/store.js'
import type { FlowEngine } from '../flows/engine.js'
import type { RecruitingHires } from '../recruiting/hires.js'
import type { Calendar } from '../recruiting/ports.js'
import { createAdmissionApi, createPublicAdmissionApi } from './api.js'
import { AdmissionConversation } from './conversation.js'
import { JourneyService } from './journey.js'

export { slackSignupUrlOf } from './journey.js'

import { type AccessState, AdmissionService, type DirectHire } from './service.js'
import type { ContractKind, Signatree } from './signatree.js'

export type AdmissionModuleDeps = {
  directHire?: (input: DirectHire) => Promise<{ applicationId: string }>
  engine: FlowEngine
  core: CoreStore
  hires: RecruitingHires
  calendar: Calendar
  gateway: ModelGateway
  actions: AgentActionLog
  linkSecret: string
  baseUrl: string
  emailDomain: string | null
  access?: AccessState
  slackSignupUrl?: string | null
  signatree?: { client: Signatree; templates: Partial<Record<ContractKind, string>> }
  documentsWhatsApp?: boolean
  documentsTemplate?: string | null
  now?: () => Date
  timeZone?: string
  notify?: (personId: string, text: string) => Promise<boolean>
}

export function createAdmissionModule(deps: AdmissionModuleDeps) {
  const service = new AdmissionService(deps)
  deps.engine.registerAgent(service.agent())
  const journey = new JourneyService({
    engine: deps.engine,
    core: deps.core,
    hires: deps.hires,
    gateway: deps.gateway,
    actions: deps.actions,
    baseUrl: deps.baseUrl,
    slackSignupUrl: deps.slackSignupUrl,
    calendar: deps.calendar,
    timeZone: deps.timeZone,
  })
  deps.engine.addActions('admission', journey.actions())
  const conversation = new AdmissionConversation({
    hires: deps.hires,
    engine: deps.engine,
    core: deps.core,
    gateway: deps.gateway,
    actions: deps.actions,
    baseUrl: deps.baseUrl,
    notify: deps.notify,
    documentsLink: (request, steps) => service.documentsLink(request, steps),
  })
  return {
    service,
    journey,
    conversation,
    routes: createAdmissionApi(service, journey),
    publicRoutes: createPublicAdmissionApi(service),
    listen: (events: CoreStore['events']) => service.listen(events),
    onHired(applicationId: string, hiredBy: string): Promise<void> {
      service
        .startFromHire(applicationId, hiredBy)
        .catch((error: unknown) =>
          console.error(
            `admission start failed for ${applicationId}`,
            error instanceof Error ? error.message : error,
          ),
        )
      return Promise.resolve()
    },
  }
}

export type AdmissionModule = ReturnType<typeof createAdmissionModule>
