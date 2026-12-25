import { Plus, TrendUp } from '@phosphor-icons/react'
import { useCallback, useState } from 'react'
import { useNavigate } from 'react-router'
import { useResource } from '../../api/use-resource.js'
import { useSession } from '../../session/session-context.js'
import { PageHeader } from '../../shell/page-header.js'
import { Button } from '../../ui/button.js'
import { localToday } from '../../ui/date.js'
import { ModelHead } from '../../ui/model-head.js'
import { ResourceView } from '../../ui/resource-view.js'
import { canRunAdmissions } from '../admission/access.js'
import { AdmissionsTable, RequestSummary } from '../admission/admissions-page.js'
import type { AdmissionRequest } from '../admission/api.js'
import { loadPeople } from '../people/load.js'
import { loadPromotions, promotionRoute } from './api.js'
import { messages } from './messages.js'
import { type PersonOption, ProposeDialog } from './propose-dialog.js'
import { requestState } from './view.js'

const text = messages.list

const everyone = (signal: AbortSignal): Promise<PersonOption[]> =>
  loadPeople(signal).then(({ rows }) =>
    rows
      .filter(({ group }) => group === 'active' || group === 'on_leave')
      .map(({ id, name }) => ({ id, name })),
  )

export function PromotionsPage() {
  const session = useSession()
  const navigate = useNavigate()
  const people = canRunAdmissions(session)
  const payroll = session.roles.includes('payroll') && !people
  const [proposing, setProposing] = useState(false)
  const resource = useResource(loadPromotions)
  const today = localToday()
  const stateOf = useCallback((request: AdmissionRequest) => requestState(request, today), [today])
  return (
    <>
      <PageHeader title={text.title} />
      <div className="e-body">
        <div className="e-model">
          <ModelHead
            eyebrow={text.eyebrow}
            title={text.title}
            pending={resource.status === 'loading'}
            summary={
              resource.status === 'ready' ? (
                <RequestSummary requests={resource.data.requests} copy={text} />
              ) : undefined
            }
            actions={
              people ? (
                <Button variant="primary" onClick={() => setProposing(true)}>
                  <Plus aria-hidden="true" />
                  {text.propose}
                </Button>
              ) : undefined
            }
          />
          <ResourceView resource={resource} loading={text.loading} shape="table" avatar error={text.failure}>
            {(data) => (
              <AdmissionsTable
                requests={data.requests}
                payroll={payroll}
                copy={text}
                basePath="/promotions"
                icon={TrendUp}
                stateOf={stateOf}
              />
            )}
          </ResourceView>
        </div>
      </div>
      {people ? (
        <ProposeDialog
          open={proposing}
          loadPeople={everyone}
          byPeopleTeam
          onClose={() => setProposing(false)}
          onOpened={(requestId) => navigate(promotionRoute(requestId))}
        />
      ) : null}
    </>
  )
}
