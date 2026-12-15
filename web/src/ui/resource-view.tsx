import { WarningCircle } from '@phosphor-icons/react'
import type { ReactNode } from 'react'
import type { Resource } from '../api/use-resource.js'
import { Button } from './button.js'
import { EmptyState } from './empty-state.js'

export function ResourceView<T>({
  resource,
  loading,
  error,
  children,
}: {
  resource: Resource<T>
  loading: string
  error: { title: string; text: string; retry: string }
  children: (data: T) => ReactNode
}) {
  if (resource.status === 'loading') {
    return (
      <p className="e-loading" role="status">
        {loading}
      </p>
    )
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
  return children(resource.data)
}
