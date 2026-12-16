import type { RecruitingContext } from './context.js'
import type { ConversationService } from './conversation.js'
import type { FunnelService } from './funnel.js'
import type { OpeningsService } from './openings.js'
import type { OpeningRequests } from './requests.js'
import type { ScreeningService } from './screening.js'

export type RecruitingServices = {
  context: RecruitingContext
  openings: OpeningsService
  screening: ScreeningService
  funnel: FunnelService
  conversation: ConversationService
  requests: OpeningRequests
}
