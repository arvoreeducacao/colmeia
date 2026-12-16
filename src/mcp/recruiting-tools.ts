import { z } from 'zod'
import { defineTool, encode, fromApi } from './tools.js'

const openingId = z.uuid().describe('Opening id, from list_openings')

export const recruitingTools = [
  defineTool({
    name: 'list_openings',
    title: 'List openings',
    description:
      'Lists the openings the signed-in person can follow: the people team sees all of them, a leader sees the openings of their teams. Each opening comes with its funnel per stage and what it is waiting for now.',
    input: z.object({
      status: z
        .enum(['open', 'draft', 'closed'])
        .default('open')
        .describe('open, draft (asked, not open yet) or closed'),
    }),
    readOnly: true,
    async run({ api }, input) {
      return fromApi(await api('GET', `/recruiting/openings?status=${encode(input.status)}`))
    },
  }),
  defineTool({
    name: 'get_opening',
    title: 'Opening details',
    description:
      'Returns one opening as the opening screen shows it: the draft, the funnel, the decisions waiting for a person and the latest work of the AI.',
    input: z.object({ openingId }),
    readOnly: true,
    async run({ api }, input) {
      return fromApi(await api('GET', `/recruiting/openings/${encode(input.openingId)}`))
    },
  }),
  defineTool({
    name: 'request_opening',
    title: 'Request an opening',
    description:
      'Asks for a new opening in plain words, the same way a leader asks in Slack (for example: "a junior SDR for the sales team who starts in January"). Only leaders and the people team can ask. Colmeia drafts the opening and may come back with questions in "questions": answer them with answer_opening_questions. The people team approves the draft before the opening is published.',
    input: z.object({
      text: z.string().trim().min(3).max(4000).describe('The request in the words of the person'),
      hiringManagerId: z
        .uuid()
        .optional()
        .describe('Person who leads the hire, when it is not the signed-in person'),
      teamId: z.uuid().nullable().optional(),
    }),
    readOnly: false,
    async run({ api }, input) {
      return fromApi(await api('POST', '/recruiting/requests', input))
    },
  }),
  defineTool({
    name: 'answer_opening_questions',
    title: 'Answer the opening questions',
    description:
      'Answers the questions Colmeia asked about a requested opening, by question id. When every question is answered, Colmeia writes the draft and sends it to the people team.',
    input: z.object({
      openingId,
      answers: z
        .array(z.object({ questionId: z.string().min(1), answer: z.string().min(1).max(1000) }))
        .min(1)
        .max(10),
    }),
    readOnly: false,
    async run({ api }, input) {
      return fromApi(
        await api('POST', `/recruiting/openings/${encode(input.openingId)}/answers`, {
          answers: input.answers,
        }),
      )
    },
  }),
  defineTool({
    name: 'list_applications',
    title: 'List applications',
    description:
      'Lists the applications of an opening, the funnel the people team and the leaders of the opening follow: candidate name and city, stage, status, screening score and rejection reason. Contact data and resumes stay in Colmeia.',
    input: z.object({
      openingId,
      stage: z.string().min(1).max(60).optional().describe('Stage key, from get_opening'),
      status: z.enum(['active', 'rejected', 'hired', 'withdrawn']).optional(),
    }),
    readOnly: true,
    async run({ api }, input) {
      const query = new URLSearchParams()
      if (input.stage) query.set('stage', input.stage)
      if (input.status) query.set('status', input.status)
      const suffix = query.size > 0 ? `?${query.toString()}` : ''
      return fromApi(
        await api('GET', `/recruiting/openings/${encode(input.openingId)}/applications${suffix}`),
      )
    },
  }),
]
