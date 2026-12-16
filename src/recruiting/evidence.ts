import type { TrialKind } from '../flows/types.js'
import type { CodingStore } from './coding/store.js'
import type { RecruitingStore } from './store.js'

export type HiringScreening = {
  score: number
  summary: string
  criteria: { criterion: string; met: boolean; note: string }[]
}

export type HiringTrial = {
  kind: TrialKind
  stage: string
  score: number | null
  summary: string
  criteria: { label: string; score: number }[]
  at: string | null
}

export type HiringEvidence = {
  applicationId: string
  openingTitle: string
  screening: HiringScreening | null
  trials: HiringTrial[]
}

export type RecruitingEvidence = {
  ofApplication(applicationId: string): Promise<HiringEvidence | undefined>
  partnerOf(applicationId: string): Promise<string | null>
}

export function createRecruitingEvidence(deps: {
  store: RecruitingStore
  coding: Pick<CodingStore, 'sessionsOfTrial'>
}): RecruitingEvidence {
  const { store, coding } = deps
  const hired = async (applicationId: string) => {
    const application = await store.getApplication(applicationId)
    if (application?.status !== 'hired') return undefined
    const opening = await store.getOpening(application.openingId)
    return opening ? { application, opening } : undefined
  }
  return {
    async ofApplication(applicationId) {
      const found = await hired(applicationId)
      if (!found) return undefined
      const { application, opening } = found
      const trials: HiringTrial[] = []
      for (const trial of await store.listTrials(application.id)) {
        if (trial.kind === 'coding') {
          const session = (await coding.sessionsOfTrial(trial.id)).findLast(
            (candidate) => candidate.status === 'done' && candidate.evaluation,
          )
          if (!session?.evaluation) continue
          trials.push({
            kind: trial.kind,
            stage: trial.stage,
            score: session.score,
            summary: session.evaluation.summary,
            criteria: session.evaluation.criteria.map(({ label, score }) => ({ label, score })),
            at: session.finishedAt,
          })
          continue
        }
        if (trial.status !== 'done' || !trial.result) continue
        trials.push({
          kind: trial.kind,
          stage: trial.stage,
          score: trial.score,
          summary: trial.result.summary,
          criteria: trial.result.criteria,
          at: trial.completedAt,
        })
      }
      const screening = application.screening
      return {
        applicationId: application.id,
        openingTitle: opening.title,
        screening: screening
          ? {
              score: screening.assessment.score,
              summary: screening.summary,
              criteria: screening.assessment.criteria,
            }
          : null,
        trials,
      }
    },
    async partnerOf(applicationId) {
      const found = await hired(applicationId)
      return found?.opening.peoplePartnerId ?? null
    },
  }
}
