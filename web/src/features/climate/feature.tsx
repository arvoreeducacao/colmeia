import { useCallback } from 'react'
import { useResource } from '../../api/use-resource.js'
import type { Feature } from '../../app/feature.js'
import { TeamRedirect, TeamScope } from '../../app/team-scope.js'
import { leadsSomeone } from '../../session/session.js'
import { useSession } from '../../session/session-context.js'
import { loadSurveys, managesClimate, teamClimatePath } from './climate-api.js'
import { ClimatePage } from './climate-list-page.js'
import { ClimateSurveyPage } from './climate-survey-page.js'
import { ClimateWizardPage } from './climate-wizard-page.js'
import './climate.css'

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
    {
      path: 'climate',
      element: (
        <TeamRedirect stay={managesClimate} to={teamClimatePath}>
          <ClimatePage />
        </TeamRedirect>
      ),
    },
    { path: 'climate/surveys/new', element: <ClimateWizardPage /> },
    {
      path: 'climate/surveys/:surveyId',
      element: (
        <TeamRedirect stay={managesClimate} to={`${teamClimatePath}/surveys/:surveyId`}>
          <ClimateSurveyPage />
        </TeamRedirect>
      ),
    },
    { path: 'climate/surveys/:surveyId/edit', element: <ClimateWizardPage /> },
    {
      path: 'me/team/climate',
      element: (
        <TeamScope>
          <ClimatePage />
        </TeamScope>
      ),
    },
    {
      path: 'me/team/climate/surveys/:surveyId',
      element: (
        <TeamScope>
          <ClimateSurveyPage />
        </TeamScope>
      ),
    },
  ],
  nav: [
    { slot: 'climate', to: '/climate', visible: managesClimate, useBadge: useOpenSurveysBadge },
    { slot: 'team_climate', to: teamClimatePath, visible: leadsSomeone },
  ],
}
