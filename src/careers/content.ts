import { type CareersContent, careersContentSchema } from './types.js'

export type CareersContentSource = {
  get(): Promise<CareersContent>
}

export function createInMemoryContent(content: CareersContent): CareersContentSource {
  const parsed = careersContentSchema.parse(content)
  return {
    async get() {
      return parsed
    },
  }
}
