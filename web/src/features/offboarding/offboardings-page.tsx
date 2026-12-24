import { SignOut } from '@phosphor-icons/react'
import { useCallback, useState } from 'react'
import { readsTalks } from '../../../../src/offboarding/talk-model.js'
import { useResource } from '../../api/use-resource.js'
import { useSession } from '../../session/session-context.js'
import { PageHeader } from '../../shell/page-header.js'
import { ButtonLink } from '../../ui/button.js'
import { ModelHead } from '../../ui/model-head.js'
import { ResourceView } from '../../ui/resource-view.js'
import { canRunAdmissions } from '../admission/access.js'
import { AdmissionsTable, RequestSummary } from '../admission/admissions-page.js'
import { type AdmissionRequest, loadOffboardings } from '../admission/api.js'
import { loadExpectedDays } from './api.js'
import { BatchApproval } from './batch-approval.js'
import { messages } from './messages.js'

const text = messages.list

export function OffboardingsPage() {
  const session = useSession()
  const payroll = session.roles.includes('payroll') && !canRunAdmissions(session)
  const people = canRunAdmissions(session)
  const [version, setVersion] = useState(0)
  const load = useCallback(
    async (signal: AbortSignal) => {
      const [data, expected] = await Promise.all([
        loadOffboardings(signal),
        people || payroll ? loadExpectedDays(signal) : {},
      ])
      const days: Record<string, string> = expected
      return { ...data, version, expectedDay: ({ id }: AdmissionRequest) => days[id] ?? null }
    },
    [version, people, payroll],
  )
  const resource = useResource(load)
  const meta =
    resource.status === 'ready' ? <RequestSummary requests={resource.data.requests} copy={text} /> : undefined
  return (
    <>
      <PageHeader title={text.title} />
      <div className="e-body">
        <div className="e-model">
          <ModelHead
            eyebrow={text.eyebrow}
            title={text.title}
            summary={meta}
            actions={
              <>
                {readsTalks(session.roles) ? (
                  <ButtonLink to="/offboardings/numbers">{messages.numbers.open}</ButtonLink>
                ) : null}
                {people ? <ButtonLink to="/offboardings/settings">{messages.reasons.open}</ButtonLink> : null}
              </>
            }
          />
          {people ? <BatchApproval onApproved={() => setVersion((value) => value + 1)} /> : null}
          <ResourceView resource={resource} loading={text.loading} shape="table" avatar error={text.failure}>
            {(data) => (
              <AdmissionsTable
                requests={data.requests}
                payroll={payroll}
                copy={text}
                basePath="/offboardings"
                icon={SignOut}
                expectedDay={data.expectedDay}
              />
            )}
          </ResourceView>
        </div>
      </div>
    </>
  )
}
