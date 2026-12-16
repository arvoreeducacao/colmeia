import type { PublishedOpeningsSource } from '../careers/openings.js'
import { type PublishedOpening, publishedOpeningSchema } from '../careers/types.js'
import type { CoreStore } from '../core/store.js'
import type { RecruitingStore } from './store.js'
import type { Opening } from './types.js'

export function createRecruitingOpeningsSource(
  store: RecruitingStore,
  core: CoreStore,
): PublishedOpeningsSource {
  async function toPublished(opening: Opening): Promise<PublishedOpening | undefined> {
    if (opening.status !== 'open' || !opening.draft || !opening.slug || !opening.publishedAt) return undefined
    const teamSize = opening.teamId
      ? (await core.listPeople({ teamId: opening.teamId, status: 'active' })).length || null
      : null
    const parsed = publishedOpeningSchema.safeParse({
      slug: opening.slug,
      title: opening.draft.title,
      team: opening.draft.teamName ?? opening.teamName ?? opening.draft.title,
      teamSize,
      workplace: { mode: opening.draft.workplace.mode, city: opening.draft.workplace.city },
      pay: opening.draft.pay,
      contract: opening.draft.contract,
      summary: opening.draft.summary,
      responsibilities: opening.draft.responsibilities,
      requirements: opening.draft.requirements,
      publishedAt: opening.publishedAt,
    })
    return parsed.success ? parsed.data : undefined
  }

  return {
    async listPublished() {
      const openings = await store.listOpenings({ status: 'open' })
      const published = await Promise.all(openings.filter((opening) => opening.listed).map(toPublished))
      return published.filter((opening): opening is PublishedOpening => opening !== undefined)
    },
    async getPublished(slug) {
      const opening = await store.getOpeningBySlug(slug)
      return opening ? toPublished(opening) : undefined
    },
  }
}
