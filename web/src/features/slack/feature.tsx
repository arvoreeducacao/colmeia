import type { Feature } from '../../app/feature.js'
import { slackHomeRedirect } from './api.js'
import { SlackPage } from './slack-page.js'
import './slack.css'

export const feature: Feature = {
  id: 'slack',
  routes: [{ path: 'me/slack', element: <SlackPage /> }],
  nav: [{ slot: 'my_slack', to: '/me/slack' }],
  homeRedirect: slackHomeRedirect,
}
