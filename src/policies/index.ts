import type { Pool } from '../db/pool.js'
import { createPoliciesApi } from './api.js'
import { type PoliciesDeps, PoliciesService } from './service.js'
import { createPolicySlackHandler } from './slack.js'
import { createPostgresPolicyStore } from './store.js'

export function createPoliciesModule(deps: Omit<PoliciesDeps, 'store'> & { pool: Pool }) {
  const { pool, ...rest } = deps
  const service = new PoliciesService({ ...rest, store: createPostgresPolicyStore(pool) })
  return {
    service,
    routes: createPoliciesApi(service),
    slackHandlers: () => [
      createPolicySlackHandler(service, 'policy', rest.baseUrl),
      createPolicySlackHandler(service, 'benefit', rest.baseUrl),
    ],
  }
}

export type PoliciesModule = ReturnType<typeof createPoliciesModule>
