import { CalendarBlank } from '@phosphor-icons/react'
import { formatCalendarDate } from '../../i18n/format.js'
import { useSession } from '../../session/session-context.js'
import { PageHeader } from '../../shell/page-header.js'
import { ButtonLink } from '../../ui/button.js'
import { ResourceView } from '../../ui/resource-view.js'
import { loadClock } from './api.js'
import { DeskPanel } from './desk-panel.js'
import { messages } from './messages.js'
import { TimeClockPanel } from './time-clock-panel.js'
import { useReloadable } from './use-reloadable.js'

const t = messages.clock
const refreshMs = 60_000

export function TimeClockPage() {
  const session = useSession()
  const { resource } = useReloadable(() => loadClock, refreshMs)
  return (
    <>
      <PageHeader
        title={t.title}
        meta={resource.status === 'ready' ? formatCalendarDate(resource.data.date, 'long') : undefined}
        actions={
          <ButtonLink to="/me/time-clock/month">
            <CalendarBlank aria-hidden="true" />
            {t.mirror}
          </ButtonLink>
        }
      />
      <div className="e-body tc-page">
        <div className="tc-main">
          <ResourceView
            resource={resource}
            loading={messages.loading}
            shape="detail"
            error={{ ...messages.failure, title: t.loadError }}
          >
            {(clock) => <TimeClockPanel clock={clock} />}
          </ResourceView>
        </div>
        <DeskPanel personId={session.person.id} />
      </div>
    </>
  )
}
