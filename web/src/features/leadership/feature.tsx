import type { Feature } from '../../app/feature.js'
import type { Session } from '../../session/session.js'
import { ConversationPage, MyConversationsPage } from './conversations-page.js'
import { LeaderPage } from './leader-page.js'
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
    { path: 'me/conversations', element: <MyConversationsPage /> },
    { path: 'me/conversations/:conversationId', element: <ConversationPage /> },
  ],
  nav: [
    { slot: 'leadership', to: '/leadership', visible: followsLeaders },
    { slot: 'my_conversations', to: '/me/conversations' },
  ],
}
