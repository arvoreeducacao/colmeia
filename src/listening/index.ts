import { ComplianceCaseService, createComplianceApi } from '../compliance/api.js'
import { ComplianceAudio, createAudioHooks } from '../compliance/audio.js'
import type { AudioObjects } from '../compliance/audio-objects.js'
import { ComplianceAudioStore } from '../compliance/audio-store.js'
import { ComplianceStore } from '../compliance/store.js'
import { ConductFindingStore } from '../conduct/store.js'
import type { CoreStore } from '../core/store.js'
import type { Pool } from '../db/pool.js'
import { ReadAudit } from '../security/audit.js'
import type { FieldVault } from '../security/vault.js'
import { createListeningApi } from './api.js'
import { ListeningChannel } from './channel.js'
import { E2eStore } from './e2e-store.js'
import { ListeningKeys } from './keys.js'
import { createNotifier } from './notify.js'
import { createListeningPage } from './page.js'
import { ListeningService, type ListeningSlack, type RecipientRoles } from './service.js'
import { createListeningSlackHandler } from './slack.js'
import { ListeningStore } from './store.js'

export type ListeningModuleDeps = {
  pool: Pool
  core: CoreStore
  vault: FieldVault
  roles: RecipientRoles
  slack?: ListeningSlack | null
  baseUrl: string
  now?: () => Date
  timeZone?: string
  conductCutoff?: Date
  reporterCost?: { m: number; t: number; p: number }
  audio?: {
    objects: AudioObjects
    token: string | null
    keepAudio: boolean
    meetingKnown: (source: string, externalId: string) => Promise<boolean>
  } | null
}

export function createListeningModule(deps: ListeningModuleDeps) {
  const e2e = new E2eStore(deps.pool)
  const keys = new ListeningKeys({
    store: e2e,
    core: deps.core,
    roles: deps.roles,
    vault: deps.vault,
    notify: createNotifier(deps.slack?.direct),
    baseUrl: deps.baseUrl,
    reporterCost: deps.reporterCost,
  })
  const audit = new ReadAudit(deps.pool)
  const cases = new ComplianceStore(deps.pool)
  const service = new ListeningService({
    store: new ListeningStore(deps.pool),
    e2e,
    keys,
    core: deps.core,
    vault: deps.vault,
    audit,
    roles: deps.roles,
    conduct: new ConductFindingStore(deps.pool),
    cases,
    conductCutoff: deps.conductCutoff,
    slack: deps.slack,
    baseUrl: deps.baseUrl,
    now: deps.now,
    timeZone: deps.timeZone,
  })
  const channel = new ListeningChannel(e2e, keys)
  const routes = createListeningApi(service, keys, channel)
  const audio = deps.audio
    ? new ComplianceAudio({
        store: new ComplianceAudioStore(deps.pool),
        cases,
        e2e,
        keys,
        audit,
        objects: deps.audio.objects,
        index: (field, value) => deps.vault.index(field, value),
        meetingKnown: deps.audio.meetingKnown,
        keepAudio: deps.audio.keepAudio,
        now: deps.now,
      })
    : null
  routes.route('/cases', createComplianceApi(new ComplianceCaseService(cases, keys, audit, audio)))
  return {
    service,
    keys,
    channel,
    audio,
    audioHooks: audio && deps.audio?.token ? createAudioHooks(audio, deps.audio.token) : null,
    routes,
    publicRoutes: createListeningPage(service),
    slackHandler: () => createListeningSlackHandler(service),
    start: () => {
      service.startCleaner()
      service.startConverter()
      audio?.startCleanup()
    },
  }
}

export type ListeningModule = ReturnType<typeof createListeningModule>
