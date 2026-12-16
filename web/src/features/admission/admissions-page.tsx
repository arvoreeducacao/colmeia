import { DoorOpen } from '@phosphor-icons/react'
import { Link } from 'react-router'
import { useResource } from '../../api/use-resource.js'
import { formatCalendarDate, plural } from '../../i18n/format.js'
import { PageHeader } from '../../shell/page-header.js'
import { EmptyState } from '../../ui/empty-state.js'
import { ResourceView } from '../../ui/resource-view.js'
import { StatusDot } from '../../ui/status-dot.js'
import { type AdmissionRequest, loadAdmissions } from './api.js'
import { messages } from './messages.js'
import { nameInTitle } from './view.js'

const text = messages.list

const isOpen = (request: AdmissionRequest) => request.closedAt === null

const dotOf = (request: AdmissionRequest) =>
  request.status === 'failed'
    ? 'risk'
    : request.status === 'awaiting_plan_approval'
      ? 'warn'
      : isOpen(request)
        ? 'agent'
        : 'idle'

export function sortAdmissions(requests: readonly AdmissionRequest[]): AdmissionRequest[] {
  return [...requests].sort((a, b) => {
    if (isOpen(a) !== isOpen(b)) return isOpen(a) ? -1 : 1
    return (
      (a.anchorDate ?? '9999').localeCompare(b.anchorDate ?? '9999') || b.createdAt.localeCompare(a.createdAt)
    )
  })
}

export function AdmissionsTable({ requests }: { requests: readonly AdmissionRequest[] }) {
  if (requests.length === 0) {
    return <EmptyState icon={DoorOpen} title={text.empty.title} text={text.empty.text} />
  }
  return (
    <table className="e-tbl">
      <caption className="e-visually-hidden">{text.caption}</caption>
      <thead>
        <tr>
          <th scope="col">{text.columns.who}</th>
          <th scope="col">{text.columns.start}</th>
          <th scope="col">{text.columns.status}</th>
        </tr>
      </thead>
      <tbody>
        {sortAdmissions(requests).map((request) => (
          <tr key={request.id}>
            <td>
              <Link className="ad-list-link" to={`/admissions/${request.id}`}>
                {nameInTitle(request.title)}
              </Link>
            </td>
            <td className="e-num">
              {request.anchorDate ? formatCalendarDate(request.anchorDate) : text.noStart}
            </td>
            <td>
              <span className="ad-list-status">
                <StatusDot status={dotOf(request)} />
                {messages.requestStatus[request.status]}
              </span>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

export function AdmissionsPage() {
  const resource = useResource(loadAdmissions)
  const meta =
    resource.status === 'ready' ? plural(resource.data.requests.filter(isOpen).length, text.open) : undefined
  return (
    <>
      <PageHeader title={text.title} meta={meta} />
      <div className="e-body">
        <ResourceView resource={resource} loading={text.loading} shape="table" error={text.failure}>
          {(data) => <AdmissionsTable requests={data.requests} />}
        </ResourceView>
      </div>
    </>
  )
}
