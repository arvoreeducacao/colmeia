import type { ReactNode } from 'react'

export function NoticeBar({ children }: { children: ReactNode }) {
  return (
    <div className="app-notice" role="status">
      {children}
    </div>
  )
}
