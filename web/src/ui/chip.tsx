import type { ReactNode } from 'react'

export function Chip({ children, outlined = false }: { children: ReactNode; outlined?: boolean }) {
  return <span className={outlined ? 'e-chip e-chip-line' : 'e-chip'}>{children}</span>
}
