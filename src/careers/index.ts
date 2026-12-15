import type { Hono } from 'hono'
import { createCareersApi } from './api.js'
import { loadCareersContent } from './config.js'
import { createInMemoryContent } from './content.js'
import type { PublishedOpeningsSource } from './openings.js'

export type PublicCareersDeps = {
  openings: PublishedOpeningsSource
  env?: NodeJS.ProcessEnv
}

export function createPublicCareers(deps: PublicCareersDeps): Hono | null {
  const content = loadCareersContent(deps.env)
  if (!content) return null
  return createCareersApi({ openings: deps.openings, content: createInMemoryContent(content) })
}
