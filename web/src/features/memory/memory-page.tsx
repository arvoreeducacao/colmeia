import { X } from '@phosphor-icons/react'
import { useCallback } from 'react'
import { useResource } from '../../api/use-resource.js'
import { useSession } from '../../session/session-context.js'
import { PageHeader } from '../../shell/page-header.js'
import { HelpTip } from '../../ui/help-tip.js'
import { ResourceView } from '../../ui/resource-view.js'
import { localToday } from '../people/format.js'
import { loadMemory } from './api.js'
import { MemoryPanel } from './memory-panel.js'
import { messages } from './messages.js'

export function NeverEnters() {
  return (
    <aside className="mm-never" aria-labelledby="mm-never">
      <h2 id="mm-never">{messages.never.title}</h2>
      <ul>
        {messages.never.items.map((item) => (
          <li key={item}>
            <X aria-hidden="true" />
            {item}
          </li>
        ))}
      </ul>
    </aside>
  )
}

export function MemoryPage() {
  const session = useSession()
  const load = useCallback((signal: AbortSignal) => loadMemory(session.person.id, session)(signal), [session])
  const resource = useResource(load)
  return (
    <>
      <PageHeader title={messages.title} />
      <div className="e-body">
        <div className="mm-page">
          <div className="mm-main">
            <p className="mm-lead">{messages.lead}</p>
            <ResourceView
              resource={resource}
              loading={messages.loading}
              shape="list"
              rows={3}
              error={messages.loadError}
            >
              {(memory) => <MemoryPanel memory={memory} today={localToday()} />}
            </ResourceView>
          </div>
          <NeverEnters />
        </div>
      </div>
    </>
  )
}

export function PersonMemorySection({ personId }: { personId: string }) {
  const session = useSession()
  const load = useCallback(
    (signal: AbortSignal) => loadMemory(personId, session)(signal),
    [personId, session],
  )
  const resource = useResource(load)
  return (
    <section className="pp-section" aria-labelledby="pp-memory">
      <h2 className="pp-h" id="pp-memory">
        {messages.section}
        <HelpTip label={messages.whoSees} text={messages.help} />
      </h2>
      <ResourceView
        resource={resource}
        loading={messages.loading}
        shape="list"
        rows={3}
        error={messages.loadError}
      >
        {(memory) => <MemoryPanel memory={memory} today={localToday()} />}
      </ResourceView>
    </section>
  )
}
