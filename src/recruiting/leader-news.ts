import type { Stage } from '../flows/types.js'
import type { InterviewReading } from './recorder/reading.js'
import type { RecruitingStore } from './store.js'

type About = {
  leaderId: string
  openingId: string
  openingTitle: string
  applicationId: string
  candidateName: string
  stage: string
}

export type LeaderNews =
  | (About & {
      kind: 'interview_read'
      next: string | null
      nextIsLeader: boolean
      decider: 'leader' | 'people_team'
      suggestion: InterviewReading['verdict']['suggestion']
      met: number
      total: number
    })
  | (About & { kind: 'moved_to_leader'; schedules: boolean })

export type LeaderNewsListener = (news: LeaderNews) => Promise<void>

async function aboutOf(
  store: Pick<RecruitingStore, 'getApplication' | 'getOpening' | 'getCandidate'>,
  applicationId: string,
) {
  const application = await store.getApplication(applicationId)
  const opening = application ? await store.getOpening(application.openingId) : undefined
  const candidate = application ? await store.getCandidate(application.candidateId) : undefined
  if (!application || !opening || !candidate) return null
  return { application, opening, candidate }
}

export async function readingNews(
  store: Pick<RecruitingStore, 'getApplication' | 'getOpening' | 'getCandidate'>,
  applicationId: string,
  stageKey: string,
  reading: InterviewReading,
): Promise<LeaderNews | null> {
  const found = await aboutOf(store, applicationId)
  if (!found) return null
  const { opening, candidate } = found
  const index = opening.stages.findIndex((stage) => stage.key === stageKey)
  const stage = opening.stages[index]
  if (!stage) return null
  const next: Stage | undefined = opening.stages[index + 1]
  return {
    kind: 'interview_read',
    leaderId: opening.hiringManagerId,
    openingId: opening.id,
    openingTitle: opening.title,
    applicationId,
    candidateName: candidate.name,
    stage: stage.name,
    next: next?.name ?? null,
    nextIsLeader: next?.owner === 'leader',
    decider: stage.owner === 'leader' ? 'leader' : 'people_team',
    suggestion: reading.verdict.suggestion,
    met: reading.criteria.filter((criterion) => criterion.evidence === 'shown').length,
    total: reading.criteria.length,
  }
}

export async function moveNews(
  store: Pick<RecruitingStore, 'getApplication' | 'getOpening' | 'getCandidate'>,
  applicationId: string,
  movedBy: string,
): Promise<LeaderNews | null> {
  const found = await aboutOf(store, applicationId)
  if (!found) return null
  const { application, opening, candidate } = found
  const stage = opening.stages.find((item) => item.key === application.stage)
  if (!stage || stage.owner !== 'leader' || movedBy === opening.hiringManagerId) return null
  return {
    kind: 'moved_to_leader',
    leaderId: opening.hiringManagerId,
    openingId: opening.id,
    openingTitle: opening.title,
    applicationId,
    candidateName: candidate.name,
    stage: stage.name,
    schedules: stage.schedulesInterview,
  }
}
