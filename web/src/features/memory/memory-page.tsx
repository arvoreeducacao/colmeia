import { useCallback } from 'react'
import { useResource } from '../../api/use-resource.js'
import { useSession } from '../../session/session-context.js'
import { messages as shellMessages } from '../../shell/messages.js'
import { PageHeader } from '../../shell/page-header.js'
import { ModelHead } from '../../ui/model-head.js'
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
          <li key={item}>{item}</li>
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
        <ModelHead eyebrow={shellMessages.modes.me} title={messages.title} summary={messages.lead} />
        <div className="mm-page">
          <div className="mm-main">
            <ResourceView
              resource={resource}
              loading={messages.loading}
              shape="rows"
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
      </h2>
      <p className="mm-section-lead">{messages.sectionLead}</p>
      <ResourceView
        resource={resource}
        loading={messages.loading}
        shape="rows"
        rows={3}
        error={messages.loadError}
      >
        {(memory) => <MemoryPanel memory={memory} today={localToday()} />}
      </ResourceView>
    </section>
  )
}
