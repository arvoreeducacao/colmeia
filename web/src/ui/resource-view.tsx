import { WarningCircle } from '@phosphor-icons/react'
import type { ReactNode } from 'react'
import type { Resource } from '../api/use-resource.js'
import { Button } from './button.js'
import { EmptyState } from './empty-state.js'
import { Skeleton, type SkeletonShape } from './skeleton.js'

export function BusyBar() {
  return <span className="e-busy-bar" aria-hidden="true" />
}

export function ResourceView<T>({
  resource,
  loading,
  shape,
  rows,
  error,
  children,
}: {
  resource: Resource<T>
  loading: string
  shape: SkeletonShape
  rows?: number
  error: { title: string; text: string; retry: string }
  children: (data: T) => ReactNode
}) {
  if (resource.status === 'loading') {
    return <Skeleton shape={shape} label={loading} rows={rows} />
  }
  if (resource.status === 'error') {
    return (
      <EmptyState
        icon={WarningCircle}
        title={error.title}
        text={error.text}
        action={<Button onClick={() => window.location.reload()}>{error.retry}</Button>}
      />
    )
  }
  return (
    <>
      {children(resource.data)}
      {resource.refreshing ? <BusyBar /> : null}
    </>
  )
}
