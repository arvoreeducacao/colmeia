import { SignOut } from '@phosphor-icons/react'
import { useCallback, useState } from 'react'
import { useResource } from '../../api/use-resource.js'
import { plural } from '../../i18n/format.js'
import { useSession } from '../../session/session-context.js'
import { PageHeader } from '../../shell/page-header.js'
import { ResourceView } from '../../ui/resource-view.js'
import { canRunAdmissions } from '../admission/access.js'
import { AdmissionsTable } from '../admission/admissions-page.js'
import { loadOffboardings } from '../admission/api.js'
import { BatchApproval } from './batch-approval.js'
import { messages } from './messages.js'

const text = messages.list

export function OffboardingsPage() {
  const session = useSession()
  const payroll = session.roles.includes('payroll') && !canRunAdmissions(session)
  const people = canRunAdmissions(session)
  const [version, setVersion] = useState(0)
  const load = useCallback(
    (signal: AbortSignal) => loadOffboardings(signal).then((data) => ({ ...data, version })),
    [version],
  )
  const resource = useResource(load)
  const meta =
    resource.status === 'ready'
      ? plural(resource.data.requests.filter((request) => request.closedAt === null).length, text.open)
      : undefined
  return (
    <>
      <PageHeader title={text.title} meta={meta} />
      <div className="e-body">
        {people ? <BatchApproval onApproved={() => setVersion((value) => value + 1)} /> : null}
        <ResourceView resource={resource} loading={text.loading} shape="table" error={text.failure}>
          {(data) => (
            <AdmissionsTable
              requests={data.requests}
              payroll={payroll}
              copy={text}
              basePath="/offboardings"
              icon={SignOut}
            />
          )}
        </ResourceView>
      </div>
    </>
  )
}
