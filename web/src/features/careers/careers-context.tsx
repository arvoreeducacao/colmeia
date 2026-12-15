import { WarningCircle } from '@phosphor-icons/react'
import { createContext, type ReactNode, useContext } from 'react'
import { Link } from 'react-router'
import { Button } from '../../ui/button.js'
import { EmptyState } from '../../ui/empty-state.js'
import { type CareersSource, careersSource } from './careers-client.js'
import { messages } from './messages.js'

const CareersContext = createContext<CareersSource>(
  careersSource(import.meta.env.VITE_CAREERS_API, import.meta.env.DEV),
)

export function CareersProvider({ source, children }: { source: CareersSource; children: ReactNode }) {
  return <CareersContext.Provider value={source}>{children}</CareersContext.Provider>
}

export function useCareers(): CareersSource {
  return useContext(CareersContext)
}

export function PublicFrame({
  companyName,
  example,
  aside,
  children,
}: {
  companyName: string | null
  example: boolean
  aside?: ReactNode
  children: ReactNode
}) {
  return (
    <div className="cp">
      <header className="cp-top">
        <Link to="/careers" className="cp-brand">
          {companyName ? <b>{companyName}</b> : null}
          <span className="cp-tagline">{messages.tagline}</span>
        </Link>
        {example ? <span className="e-chip">{messages.exampleData}</span> : null}
        <span className="cp-top-space" />
        {aside}
      </header>
      <main className="cp-main">{children}</main>
    </div>
  )
}

export function PublicLoading() {
  return (
    <p className="cp-loading" role="status">
      {messages.loading}
    </p>
  )
}

export function PublicLoadError({ onRetry }: { onRetry: () => void }) {
  return (
    <EmptyState
      icon={WarningCircle}
      title={messages.loadError.title}
      text={messages.loadError.text}
      action={<Button onClick={onRetry}>{messages.loadError.retry}</Button>}
    />
  )
}
