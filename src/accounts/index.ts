import type { Hono } from 'hono'
import type { AccessSystem } from '../access/model.js'
import { type AccessExecutor, ExecutorFailure } from '../access/ports.js'
import type { AuthEnv } from '../auth/middleware.js'
import type { Person } from '../core/types.js'
import type { ExitPowers } from '../offboarding/exit-desk.js'
import { type SyncLoop, startSyncLoop } from '../time/sync-loop.js'
import { createArvoreReader } from './arvore.js'
import { createArvoreExecutor } from './arvore-executor.js'
import { createAwsReader } from './aws.js'
import { createCloudflareReader } from './cloudflare.js'
import type { AccountsConfig } from './config.js'
import { createExecutorCheckRoutes, type ExecutorStatus } from './executor-check.js'
import { executorReadersOf } from './executor-readers.js'
import {
  createExecutorServiceClient,
  createServiceSender,
  type ExecutorServiceClient,
  mergeExecutors,
  type ServiceSystem,
  serviceExecutorsOf,
} from './executor-service.js'
import { createExitService } from './exit-service.js'
import { createGitHubReader } from './github.js'
import { createGlitchtipReader } from './glitchtip.js'
import { createGoogleReader } from './google.js'
import { googleCreator, type RecoveryEmail } from './google-creator.js'
import { createHubSpotReader } from './hubspot.js'
import { createInternalUsersReader, internalUserSystems } from './internal-users.js'
import { createMetabaseReader } from './metabase.js'
import { createPhotoRoutes, type PhotoPeople } from './photos.js'
import { createPostHogReader } from './posthog.js'
import { AccountReadings, readSystemLabels } from './readings.js'
import {
  awsRemover,
  cloudflareRemover,
  githubRemover,
  googleRemover,
  googleServiceRemover,
  hubspotRemover,
} from './removers.js'
import { type AccountRemover, createAccountRevoker, type RevokerPeople } from './revoker.js'
import { createSlackReader } from './slack.js'
import { type AccountReader, executorReadSystemIds, type ReadSystemId, readSystemIds } from './types.js'

export { loadAccountsConfig } from './config.js'
export { SIGN_UP_SYSTEMS } from './executor-service.js'
export type { ReadSystemView, Stray } from './readings.js'
export { AccountReadings } from './readings.js'

export type ReadListener = (systems: AccessSystem[]) => Promise<void>

export type AccountsModule = {
  readings: AccountReadings
  executors: AccessExecutor[]
  exits: ExitPowers | undefined
  githubLogin(person: Person): Promise<string | null>
  refreshExecutors(): Promise<AccessSystem[]>
  executorsReady(): boolean
  afterRead(listener: ReadListener): void
  photoRoutes(people: PhotoPeople): Hono<AuthEnv>
  executorStatus(): ExecutorStatus
  executorRoutes(deps: { people: RevokerPeople; domains: readonly string[] }): Hono<AuthEnv>
  start(): SyncLoop | undefined
}

export function readersOf(config: AccountsConfig, fetcher: typeof fetch = fetch): AccountReader[] {
  const readers: AccountReader[] = []
  if (config.google) readers.push(createGoogleReader(config.google, fetcher))
  if (config.github) readers.push(createGitHubReader(config.github, fetcher))
  if (config.aws) readers.push(createAwsReader(config.aws))
  if (config.slack) readers.push(createSlackReader(config.slack.botToken, fetcher))
  if (config.arvore) readers.push(createArvoreReader(config.arvore, fetcher))
  if (config.metabase) readers.push(createMetabaseReader(config.metabase, fetcher))
  if (config.posthog) readers.push(createPostHogReader(config.posthog, fetcher))
  if (config.glitchtip) readers.push(createGlitchtipReader(config.glitchtip, fetcher))
  if (config.hubspot) readers.push(createHubSpotReader(config.hubspot, fetcher))
  if (config.cloudflare) readers.push(createCloudflareReader(config.cloudflare, fetcher))
  for (const system of internalUserSystems) {
    const internal = config.internal[system]
    if (internal) readers.push(createInternalUsersReader(system, internal, fetcher))
  }
  return readers
}

export function removersOf(
  config: AccountsConfig,
  fetcher: typeof fetch = fetch,
  service?: ExecutorServiceClient,
): AccountRemover[] {
  const removers: AccountRemover[] = []
  const { systems, google, awsDisableFunctionArn, cloudflareToken } = config.revoke
  const byService = config.googleSuspendByService
  for (const system of systems) {
    if (system === 'google' && config.google && byService && service)
      removers.push(googleServiceRemover(config.google, service, fetcher))
    if (system === 'google' && config.google && google && !byService)
      removers.push(googleRemover(config.google, google, fetcher))
    if (system === 'github' && config.github) removers.push(githubRemover(config.github, fetcher))
    if (system === 'aws' && config.aws && awsDisableFunctionArn)
      removers.push(
        awsRemover({
          identityStoreId: config.aws.identityStoreId,
          region: config.aws.region,
          disableFunctionArn: awsDisableFunctionArn,
          readRoleArn: config.aws.roleArn,
        }),
      )
    if (system === 'cloudflare' && config.cloudflare && cloudflareToken)
      removers.push(cloudflareRemover(config.cloudflare, cloudflareToken, fetcher))
    if (system === 'hubspot' && config.hubspot) removers.push(hubspotRemover(config.hubspot, fetcher))
  }
  return removers
}

export function executorsOf(
  config: AccountsConfig,
  people: RevokerPeople | null,
  fetcher: typeof fetch = fetch,
  recoveryEmail?: RecoveryEmail,
  service?: ExecutorServiceClient,
): AccessExecutor[] {
  const executors: AccessExecutor[] = []
  if (config.arvoreExecutor) executors.push(createArvoreExecutor(config.arvoreExecutor, fetcher))
  const { google, googleCreate } = config.revoke
  const creator =
    googleCreate && google && recoveryEmail ? googleCreator(google, { recoveryEmail, fetcher }) : null
  if (people)
    for (const remover of removersOf(config, fetcher, service)) {
      const executor = createAccountRevoker(remover, people)
      executors.push(executor.systemId === 'google' && creator ? { ...executor, grant: creator } : executor)
    }
  if (config.executorMode !== 'on') return executors
  return executors.map((executor) => ({ ...executor, findsAccount: true }))
}

const isReadSystem = (id: string): id is ReadSystemId => (readSystemIds as readonly string[]).includes(id)

export function accessSystemOf(system: ServiceSystem): AccessSystem {
  if (isReadSystem(system.id)) return { id: system.id, ...readSystemLabels[system.id] }
  return { id: system.id, name: system.name, icon: null }
}

export function githubLoginFrom(readings: AccountReadings, people: RevokerPeople) {
  return async (person: Person): Promise<string | null> => {
    const everyone = await people.listPeople()
    const known = everyone.some((item) => item.id === person.id) ? everyone : [...everyone, person]
    const logins = readings
      .accountsOf('github', known, person.id)
      .flatMap((account) => (account.login ? [account.login] : []))
    return logins.length === 1 ? (logins[0] ?? null) : null
  }
}

export function createAccountsModule(deps: {
  config: AccountsConfig
  people?: RevokerPeople
  readers?: AccountReader[]
  executors?: AccessExecutor[]
  executorService?: ExecutorServiceClient
  recoveryEmail?: RecoveryEmail
  log?: (message: string, error?: unknown) => void
  now?: () => Date
}): AccountsModule {
  const log = deps.log ?? ((message: string, error?: unknown) => console.error(message, error))
  const send = deps.config.executorService ? createServiceSender(deps.config.executorService) : undefined
  const service =
    deps.executorService ??
    (deps.config.executorService && send
      ? createExecutorServiceClient(deps.config.executorService, {}, send)
      : undefined)
  const mode = service ? deps.config.executorMode : 'off'
  const local = readersOf(deps.config)
  const readers = deps.readers ?? [
    ...local,
    ...(service && mode !== 'off'
      ? executorReadersOf(service).filter((reader) => !local.some((own) => own.systemId === reader.systemId))
      : []),
  ]
  const readings = new AccountReadings({
    readers,
    log,
    offReason: (systemId, name) =>
      (executorReadSystemIds as readonly string[]).includes(systemId) && mode === 'off'
        ? `A Colmeia lê ${name} pelo serviço de acessos, e essa leitura está desligada.`
        : null,
  })
  const own =
    deps.executors ?? executorsOf(deps.config, deps.people ?? null, fetch, deps.recoveryEmail, service)
  const executors = [...own]
  const people = deps.people
  const githubLogin = people ? githubLoginFrom(readings, people) : async () => null
  const listeners: ReadListener[] = []
  const now = deps.now ?? (() => new Date())
  let ready = mode !== 'on' || !people
  let status: ExecutorStatus = { mode, readAt: null, error: null, systems: [] }

  const readSystems = async (): Promise<ServiceSystem[]> => {
    if (!service || mode === 'off') return []
    try {
      const systems = await service.systems()
      status = { mode, readAt: now().toISOString(), error: null, systems }
      return systems
    } catch (error) {
      status = {
        ...status,
        readAt: now().toISOString(),
        error: error instanceof ExecutorFailure ? error.message : 'Não deu para ler o serviço de acessos.',
      }
      throw error
    }
  }

  const refreshExecutors = async (): Promise<AccessSystem[]> => {
    if (!service || mode === 'off') return []
    const systems = await readSystems()
    if (mode !== 'on' || !people) return []
    executors.splice(
      0,
      executors.length,
      ...mergeExecutors(own, serviceExecutorsOf(systems, service, { people, githubLogin })),
    )
    ready = true
    return systems.filter((system) => system.grant || system.revoke).map(accessSystemOf)
  }

  const readAll = async () => {
    await readings.refresh()
    let systems: AccessSystem[] = []
    try {
      systems = await refreshExecutors()
    } catch (error) {
      log('access executor systems failed', error)
    }
    for (const listener of listeners) await listener(systems)
  }

  return {
    readings,
    executors,
    exits: send && deps.config.exits ? createExitService(send) : undefined,
    githubLogin,
    refreshExecutors,
    executorsReady: () => ready,
    afterRead: (listener) => {
      listeners.push(listener)
    },
    photoRoutes: (people) => createPhotoRoutes({ people, photos: readings }),
    executorStatus: () => status,
    executorRoutes: (routeDeps) =>
      createExecutorCheckRoutes({
        status: () => status,
        client: service,
        people: routeDeps.people,
        domains: routeDeps.domains,
      }),
    start() {
      if (readings.configured.length === 0 && mode === 'off') return undefined
      const loop = startSyncLoop({
        intervalMs: deps.config.intervalMs,
        run: readAll,
        onError: (error) => log('account reading failed', error),
      })
      void loop.runNow()
      return loop
    },
  }
}
