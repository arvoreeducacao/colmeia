import { z } from 'zod'

const link = z.url({ protocol: /^https$/ })

export const peopleBoardSchema = z.object({
  name: z.string(),
  description: z.string(),
  newRequestUrl: link,
})
export type PeopleBoard = z.infer<typeof peopleBoardSchema>

export const ownRequestSchema = z.object({
  id: z.string(),
  url: link,
  title: z.string(),
  stageLabel: z.string().nullable(),
  waitingOnYou: z.boolean(),
  createdAt: z.string(),
})
export type OwnRequest = z.infer<typeof ownRequestSchema>

export const peopleRequestsSchema = z.object({
  board: peopleBoardSchema.nullable(),
  requests: z.array(ownRequestSchema),
})
export type PeopleRequests = z.infer<typeof peopleRequestsSchema>
