import type { Session } from '../../session/session.js'

export const canRunAdmissions = (session: Pick<Session, 'roles'>) =>
  session.roles.some((role) => role === 'people_team' || role === 'admin')

export const canFollowAdmissions = (session: Pick<Session, 'roles'>) =>
  canRunAdmissions(session) || session.roles.includes('payroll')
