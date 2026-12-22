import { z } from 'zod'
import { type PersonFieldName, personFieldTiers } from '../core/fields.js'
import { seniorityOf } from '../core/positions.js'
import { defineTool, encode, fromApi } from './tools.js'

const fieldNames = Object.keys(personFieldTiers).filter(
  (field) => personFieldTiers[field as PersonFieldName] !== 'self_declared',
) as [PersonFieldName, ...PersonFieldName[]]
const calendarDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'use YYYY-MM-DD')

export const profilePurpose = 'mcp:get_my_profile'

export const peopleTools = [
  defineTool({
    name: 'get_my_profile',
    title: 'My profile',
    description:
      'Returns the signed-in person: name, work email, status, start date, position, team, leader, direct reports and roles. Protected fields (phone, address, documents, bank account, salary) are read only when named in "fields"; each one is written to the read audit, so ask only for what the question needs.',
    input: z.object({
      fields: z
        .array(z.enum(fieldNames))
        .max(fieldNames.length)
        .optional()
        .describe('Protected fields to read, only when the person asked for them'),
    }),
    readOnly: true,
    async run({ viewer, people }, input) {
      const me = await people.getPerson(viewer.personId)
      if (!me) return { ok: false, error: 'not_found' }
      const [teams, positions, reports, leader] = await Promise.all([
        people.listTeams(),
        people.listPositions(),
        people.directReports(me.id),
        me.leaderId ? people.getPerson(me.leaderId) : Promise.resolve(undefined),
      ])
      const position = positions.find((item) => item.id === me.positionId)
      const team = teams.find((item) => item.id === me.teamId)
      const ref = (person: { id: string; name: string; preferredName: string | null }) => ({
        id: person.id,
        name: person.preferredName ?? person.name,
      })
      const fields = []
      for (const field of new Set(input.fields ?? [])) {
        fields.push({
          field,
          tier: personFieldTiers[field],
          value: await people.readField(viewer, me.id, field, profilePurpose),
        })
      }
      return {
        ok: true,
        data: {
          person: {
            id: me.id,
            name: me.name,
            preferredName: me.preferredName,
            workEmail: me.workEmail,
            status: me.status,
            startDate: me.startDate,
            positionTitle: position?.title ?? null,
            level: seniorityOf(me, position),
            teamName: team?.name ?? null,
          },
          roles: viewer.roles,
          leader: leader ? ref(leader) : null,
          directReports: reports.filter((person) => person.status !== 'offboarded').map(ref),
          fields,
        },
      }
    },
  }),
  defineTool({
    name: 'get_my_time_off',
    title: 'My time off',
    description:
      'Lists the time off of the signed-in person: vacation and day-off requests with their status, and the vacation periods with the days earned, taken and left. A period marked estimated did not come from payroll, so its balance may change. A period without a deadline belongs to a contractor, for whom the labor deadlines do not apply.',
    input: z.object({}),
    readOnly: true,
    async run({ api }) {
      return fromApi(await api('GET', '/time/time-off/me'))
    },
  }),
  defineTool({
    name: 'request_time_off',
    title: 'Request time off',
    description:
      'Asks for vacation or a day off for the signed-in person. The leader approves it in Colmeia. For vacation, ask the person whether they sell vacation days (yes or no) and whether they want the 13th salary advance before calling. Colmeia refuses dates in the past, vacation sooner than the notice of the company, overlaps with another request and vacation that breaks the labor rules, and answers with the reason.',
    input: z.object({
      kind: z.enum(['vacation', 'day_off']),
      startDate: calendarDate,
      endDate: calendarDate,
      sellDays: z.boolean().optional().describe('Vacation only: whether the person sells vacation days'),
      thirteenthAdvance: z
        .boolean()
        .optional()
        .describe('Vacation only: whether the person wants the 13th salary advance'),
    }),
    readOnly: false,
    async run({ api }, input) {
      return fromApi(await api('POST', '/time/time-off/requests', input))
    },
  }),
  defineTool({
    name: 'cancel_time_off_request',
    title: 'Cancel a time off request',
    description:
      'Cancels a pending time off request of the signed-in person. Approved time off is changed by the people team.',
    input: z.object({ requestId: z.uuid() }),
    readOnly: false,
    async run({ api }, input) {
      return fromApi(await api('POST', `/time/time-off/requests/${encode(input.requestId)}/cancel`))
    },
  }),
]
