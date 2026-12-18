import type { Feature } from '../../app/feature.js'
import { leadsSomeone, type Session } from '../../session/session.js'
import { ConversationPage, MyConversationsPage } from './conversations-page.js'
import { LeaderPage, MyLeadershipPage } from './leader-page.js'
import { LeadersPage } from './leaders-page.js'
import { RubricPage } from './rubric-page.js'
import './leadership.css'

export const followsLeaders = (session: Session) => session.roles.includes('people_team')

export const feature: Feature = {
  id: 'leadership',
  routes: [
    { path: 'leadership', element: <LeadersPage /> },
    { path: 'leadership/rubric', element: <RubricPage /> },
    { path: 'leadership/:leaderId', element: <LeaderPage /> },
    { path: 'me/leadership', element: <MyLeadershipPage /> },
    { path: 'me/conversations', element: <MyConversationsPage /> },
    { path: 'me/conversations/:conversationId', element: <ConversationPage /> },
  ],
  nav: [
    { slot: 'leadership', to: '/leadership', visible: followsLeaders },
    { slot: 'team_leadership', to: '/me/leadership', visible: leadsSomeone },
    { slot: 'my_conversations', to: '/me/conversations' },
  ],
}
