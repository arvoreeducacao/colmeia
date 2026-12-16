import { useCallback } from 'react'
import { useResource } from '../../api/use-resource.js'
import type { Feature } from '../../app/feature.js'
import type { Session } from '../../session/session.js'
import { useSession } from '../../session/session-context.js'
import { loadSurveys, managesClimate } from './climate-api.js'
import { ClimatePage } from './climate-list-page.js'
import { ClimateSurveyPage } from './climate-survey-page.js'
import { ClimateWizardPage } from './climate-wizard-page.js'
import './climate.css'

function useFollowsASurvey(): boolean {
  const session = useSession()
  const load = useCallback((signal: AbortSignal) => loadSurveys(session)(signal), [session])
  const resource = useResource(load)
  return resource.status === 'ready' && resource.data.length > 0
}

function useOpenSurveysBadge(): number | undefined {
  const session = useSession()
  const load = useCallback((signal: AbortSignal) => loadSurveys(session)(signal), [session])
  const resource = useResource(load)
  if (resource.status !== 'ready') return undefined
  return resource.data.filter((survey) => survey.status === 'open').length
}

export const feature: Feature = {
  id: 'climate',
  routes: [
    { path: 'climate', element: <ClimatePage /> },
    { path: 'climate/surveys/new', element: <ClimateWizardPage /> },
    { path: 'climate/surveys/:surveyId', element: <ClimateSurveyPage /> },
    { path: 'climate/surveys/:surveyId/edit', element: <ClimateWizardPage /> },
  ],
  nav: [
    { slot: 'climate', to: '/climate', visible: managesClimate, useBadge: useOpenSurveysBadge },
    {
      slot: 'team_climate',
      to: '/climate',
      visible: (session: Session) => !managesClimate(session),
      useVisible: useFollowsASurvey,
    },
  ],
}
