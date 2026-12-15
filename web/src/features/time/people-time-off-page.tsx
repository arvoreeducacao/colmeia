import { Export } from '@phosphor-icons/react'
import type { Session } from '../../session/session.js'
import { useSession } from '../../session/session-context.js'
import { PageHeader } from '../../shell/page-header.js'
import { ResourceView } from '../../ui/resource-view.js'
import { exportHref, loadBoard } from './api.js'
import { messages } from './messages.js'
import { TimeOffBoard } from './time-off-board.js'
import { useReloadable } from './use-reloadable.js'

const t = messages.timeOff

export function canExport(session: Session): boolean {
  return session.roles.some((role) => role === 'people_team' || role === 'payroll')
}

export function PeopleTimeOffPage() {
  const session = useSession()
  const { resource, reload } = useReloadable(() => loadBoard({ scope: 'company' }))
  const board = resource.status === 'ready' ? resource.data : undefined
  return (
    <>
      <PageHeader
        title={t.peopleTitle}
        actions={
          board && canExport(session) ? (
            <a className="e-btn e-btn-default" href={exportHref(board.from, board.to)} download>
              <Export aria-hidden="true" />
              {t.toPayroll}
            </a>
          ) : null
        }
      />
      <div className="e-body">
        <ResourceView
          resource={resource}
          loading={messages.loading}
          error={{ ...messages.failure, title: t.loadError }}
        >
          {(data) => <TimeOffBoard board={data} onDecided={reload} />}
        </ResourceView>
      </div>
    </>
  )
}
