import { createPasskeysApi } from './api.js'
import { type PasskeyDeps, PasskeyService } from './service.js'

export function createPasskeysModule(deps: PasskeyDeps) {
  const service = new PasskeyService(deps)
  return { service, routes: createPasskeysApi(service) }
}

export type PasskeysModule = ReturnType<typeof createPasskeysModule>

export { requireFreshPasskey } from './gate.js'
export { PasskeyStore } from './store.js'
