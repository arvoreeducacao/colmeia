import { createContext, type ReactNode, useCallback, useContext, useEffect, useState } from 'react'
import type { NavItem, NavSlot } from './nav.js'

export type NavCounts = Readonly<Partial<Record<NavSlot, number>>>

const CountsContext = createContext<NavCounts>({})

export const useNavCounts = (): NavCounts => useContext(CountsContext)

function CountReader({
  slot,
  useBadge,
  onCount,
}: {
  slot: NavSlot
  useBadge: () => number | undefined
  onCount: (slot: NavSlot, count: number) => void
}) {
  const count = useBadge() ?? 0
  useEffect(() => onCount(slot, count), [slot, count, onCount])
  return null
}

export function NavCountsProvider({ items, children }: { items: readonly NavItem[]; children: ReactNode }) {
  const [counts, setCounts] = useState<NavCounts>({})
  const onCount = useCallback(
    (slot: NavSlot, count: number) =>
      setCounts((current) => ((current[slot] ?? 0) === count ? current : { ...current, [slot]: count })),
    [],
  )
  return (
    <CountsContext.Provider value={counts}>
      {items.map((item) =>
        item.useBadge ? (
          <CountReader key={item.slot} slot={item.slot} useBadge={item.useBadge} onCount={onCount} />
        ) : null,
      )}
      {children}
    </CountsContext.Provider>
  )
}

export function sumCounts(items: readonly NavItem[], counts: NavCounts): { count: number; strong: boolean } {
  return items.reduce(
    (total, item) => {
      const count = counts[item.slot] ?? 0
      return {
        count: total.count + count,
        strong: total.strong || (count > 0 && item.strongBadge === true),
      }
    },
    { count: 0, strong: false },
  )
}

export function NavCount({ count, strong }: { count: number; strong?: boolean }) {
  if (count === 0) return null
  return <span className={strong ? 'c e-num is-strong' : 'c e-num'}>{count.toLocaleString('pt-BR')}</span>
}
