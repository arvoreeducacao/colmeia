import { canEditOfficePlan } from '../../../../src/org/plan.js'
import type { Session } from '../../session/session.js'

export const planEditorPath = '/office/plan'

export const canEditPlan = (session: Session) => canEditOfficePlan(session.roles)
