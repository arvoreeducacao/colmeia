import type { Viewer } from '../../core/types.js'
import { type RecruitingContext, RecruitingError } from '../context.js'
import type { FunnelService } from '../funnel.js'
import type { TrialSession } from '../trials/store.js'
import type { CodingFunnel } from './service.js'

export function codingFunnel(ctx: RecruitingContext, funnel: FunnelService): CodingFunnel {
  const atTrial = async (viewer: Viewer, trial: TrialSession) => {
    const loaded = await ctx.requireApplication(viewer, trial.applicationId)
    if (loaded.application.status !== 'active' || loaded.application.stage !== trial.stage)
      throw new RecruitingError('invalid_state', 'the application left the coding stage')
    return loaded
  }
  return {
    advance: async (viewer, trial, note) => {
      const { opening } = await atTrial(viewer, trial)
      const next = opening.stages[opening.stages.findIndex((stage) => stage.key === trial.stage) + 1]
      if (!next) throw new RecruitingError('invalid_state', 'no stage after the coding stage')
      await funnel.move(viewer, trial.applicationId, next.key, note)
    },
    reject: async (viewer, trial, reason) => {
      await atTrial(viewer, trial)
      await funnel.reject(viewer, trial.applicationId, { reason })
    },
    talk: async (viewer, trial, note) => {
      const { opening } = await atTrial(viewer, trial)
      const stage = ctx.stageOf(opening, trial.stage)
      const who = await ctx.nameOf(viewer.personId)
      await ctx.event(
        trial.applicationId,
        viewer.personId,
        'trial_talk',
        `${who} quer conversar sobre a ${stage.name} antes de decidir${note ? `: ${note}` : ''}`,
        { stage: stage.key },
      )
    },
    nameOf: (personId) => ctx.nameOf(personId),
  }
}
