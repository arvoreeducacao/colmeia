import type { ReactNode } from 'react'
import type { Resource } from '../api/use-resource.js'
import { ErrorState } from './empty-state.js'
import { Skeleton, type SkeletonOptions, type SkeletonShape } from './skeleton.js'

export function BusyBar() {
  return <span className="e-busy-bar" aria-hidden="true" />
}

export function ResourceView<T>({
  resource,
  loading,
  shape,
  error,
  children,
  ...bones
}: SkeletonOptions & {
  resource: Resource<T>
  loading: string
  shape: SkeletonShape
  error: { title: string; text: string; retry: string }
  children: (data: T) => ReactNode
}) {
  if (resource.status === 'loading') {
    return <Skeleton shape={shape} label={loading} {...bones} />
  }
  if (resource.status === 'error') {
    return (
      <ErrorState
        title={error.title}
        text={error.text}
        retry={error.retry}
        onRetry={resource.retry ?? (() => window.location.reload())}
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
