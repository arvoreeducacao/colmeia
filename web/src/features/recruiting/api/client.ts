import type { z } from 'zod'
import { ApiError, fetchJson } from '../../../api/fetch-json.js'
import {
  type Application,
  type AssessmentRow,
  applicationSchema,
  assessmentsListSchema,
  type OpeningDetail,
  type OpeningSetup,
  type OpeningStatus,
  type OpeningsList,
  openingDetailSchema,
  openingSetupSchema,
  openingsListSchema,
} from './schemas.js'

export type RecruitingClient = {
  listOpenings(status: OpeningStatus): Promise<OpeningsList>
  getOpening(openingId: string): Promise<OpeningDetail>
  getOpeningSetup(openingId: string): Promise<OpeningSetup>
  decide(decisionId: string, optionId: string): Promise<void>
  undoActivity(activityId: string): Promise<void>
  askAgent(openingId: string, text: string): Promise<void>
  getApplication(applicationId: string): Promise<Application>
  askAboutApplication(applicationId: string, text: string): Promise<void>
  approveForOffer(applicationId: string): Promise<void>
  rejectWithFeedback(applicationId: string): Promise<void>
  listAssessments(): Promise<AssessmentRow[]>
}

export function createHttpRecruitingClient(
  fetcher: typeof fetch = (input, init) => fetch(input, init),
  basePath = '/api/recruiting',
): RecruitingClient {
  const id = encodeURIComponent
  const read = <Schema extends z.ZodType>(path: string, schema: Schema) =>
    fetchJson(`${basePath}${path}`, schema, {}, fetcher)
  const send = async (path: string, body: unknown = {}): Promise<void> => {
    const response = await fetcher(`${basePath}${path}`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { accept: 'application/json', 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
    if (!response.ok) throw new ApiError(response.status, `${basePath}${path}`)
  }

  return {
    listOpenings: (status) => read(`/openings?status=${status}`, openingsListSchema),
    getOpening: (openingId) => read(`/openings/${id(openingId)}`, openingDetailSchema),
    getOpeningSetup: (openingId) => read(`/openings/${id(openingId)}/setup`, openingSetupSchema),
    decide: (decisionId, optionId) => send(`/decisions/${id(decisionId)}`, { optionId }),
    undoActivity: (activityId) => send(`/activities/${id(activityId)}/undo`),
    askAgent: (openingId, text) => send(`/openings/${id(openingId)}/requests`, { text }),
    getApplication: (applicationId) => read(`/applications/${id(applicationId)}`, applicationSchema),
    askAboutApplication: (applicationId, text) =>
      send(`/applications/${id(applicationId)}/requests`, { text }),
    approveForOffer: (applicationId) => send(`/applications/${id(applicationId)}/approve-for-offer`),
    rejectWithFeedback: (applicationId) =>
      send(`/applications/${id(applicationId)}/reject`, { feedback: true }),
    listAssessments: async () => (await read('/assessments', assessmentsListSchema)).assessments,
  }
}
