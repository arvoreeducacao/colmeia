import type { AgentActionLog } from '../agents/actions.js'
import type { ModelGateway } from '../agents/gateway.js'
import type { CoreStore } from '../core/store.js'
import type { FlowEngine } from '../flows/engine.js'
import type { RecruitingHires } from '../recruiting/hires.js'
import type { Calendar } from '../recruiting/ports.js'
import { createAdmissionApi, createPublicAdmissionApi } from './api.js'
import { type AccessState, AdmissionService } from './service.js'

export type AdmissionModuleDeps = {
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
  now?: () => Date
  timeZone?: string
}

export function createAdmissionModule(deps: AdmissionModuleDeps) {
  const service = new AdmissionService(deps)
  deps.engine.registerAgent(service.agent())
  return {
    service,
    routes: createAdmissionApi(service),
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
