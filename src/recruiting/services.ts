import type { RecruitingContext } from './context.js'
import type { OpeningsService } from './openings.js'
import type { ScreeningService } from './screening.js'

export type RecruitingServices = {
  context: RecruitingContext
  openings: OpeningsService
  screening: ScreeningService
}
