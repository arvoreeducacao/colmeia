import { WarningCircle } from '@phosphor-icons/react'
import { createContext, type ReactNode, useContext, useEffect, useState } from 'react'
import { Link } from 'react-router'
import { Button } from '../../ui/button.js'
import { EmptyState } from '../../ui/empty-state.js'
import { Skeleton, type SkeletonOptions, type SkeletonShape } from '../../ui/skeleton.js'
import { type CareersSource, careersSource, type PublicBrand } from './careers-client.js'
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

function usePublicBrand(): PublicBrand | null {
  const { client } = useCareers()
  const [brand, setBrand] = useState<PublicBrand | null>(null)
  useEffect(() => {
    let live = true
    client.getBrand().then((found) => {
      if (live) setBrand(found)
    })
    return () => {
      live = false
    }
  }, [client])
  return brand
}

export function PublicFrame({
  companyName,
  example,
  aside,
  loading = false,
  brand: given,
  children,
}: {
  companyName: string | null
  example: boolean
  aside?: ReactNode
  loading?: boolean
  brand?: PublicBrand | null
  children: ReactNode
}) {
  const loaded = usePublicBrand()
  const brand = given === undefined ? loaded : given
  const logo = brand?.logo.light ?? null
  return (
    <div className="cp">
      <header className="cp-top">
        <Link to="/careers" className="cp-brand">
          {logo ? <img className="cp-logo" src={logo} alt={companyName ?? brand?.name ?? ''} /> : null}
          {!logo && companyName ? <b>{companyName}</b> : null}
          {!logo && !companyName && loading ? (
            <i className="sk-bone cp-brand-bone" aria-hidden="true" />
          ) : null}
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

export function PublicLoading({ shape, ...bones }: SkeletonOptions & { shape: SkeletonShape }) {
  return (
    <div className="cp-loading">
      <Skeleton shape={shape} label={messages.loading} {...bones} />
    </div>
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
