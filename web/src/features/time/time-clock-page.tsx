import { CalendarBlank } from '@phosphor-icons/react'
import { useSession } from '../../session/session-context.js'
import { messages as shellMessages } from '../../shell/messages.js'
import { PageHeader } from '../../shell/page-header.js'
import { ButtonLink } from '../../ui/button.js'
import { ModelHead } from '../../ui/model-head.js'
import { ResourceView } from '../../ui/resource-view.js'
import { loadMe } from './clock-api.js'
import { clockText } from './clock-messages.js'
import { DeskPanel } from './desk-panel.js'
import { TimeClockPanel } from './time-clock-panel.js'
import { useReloadable } from './use-reloadable.js'

const t = clockText.me
const refreshMs = 60_000

export function TimeClockPage() {
  const session = useSession()
  const { resource, reload } = useReloadable(() => loadMe, refreshMs)
  return (
    <>
      <PageHeader
        title={t.pageTitle}
        actions={
          <ButtonLink to="/me/time-clock/month">
            <CalendarBlank aria-hidden="true" />
            {t.mirror}
          </ButtonLink>
        }
      />
      <div className="e-body tc-page">
        <ModelHead eyebrow={shellMessages.modes.me} title={t.pageTitle} />
        <div className="tc-main">
          <ResourceView
            resource={resource}
            loading={clockText.loading}
            shape="detail"
            error={{ ...clockText.failure, title: t.loadError }}
          >
            {(me) => <TimeClockPanel me={me} worker={session.person.name} onChanged={reload} />}
          </ResourceView>
        </div>
        <DeskPanel />
      </div>
    </>
  )
}
