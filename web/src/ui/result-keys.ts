const rows = 'tbody tr, li, [role="row"]'
const targets = 'a[href], button:not(:disabled)'
const scopes = '[role="dialog"], dialog, main'
const asides = 'nav, [role="tablist"], [role="menu"], [role="listbox"]'

export type ResultMove = { to: 'result'; index: number } | { to: 'search' } | null

export function resultMove(key: string, index: number, count: number): ResultMove {
  if (key === 'ArrowDown') return index + 1 < count ? { to: 'result', index: index + 1 } : null
  if (index < 0) return null
  if (key === 'ArrowUp') return index === 0 ? { to: 'search' } : { to: 'result', index: index - 1 }
  if (key === 'Home') return { to: 'result', index: 0 }
  if (key === 'End') return { to: 'result', index: count - 1 }
  return key === 'Escape' || (key.length === 1 && key !== ' ') ? { to: 'search' } : null
}

export function resultsOf(field: HTMLElement): HTMLElement[] {
  const scope = field.closest(scopes) ?? field.ownerDocument.body
  const found = new Set<HTMLElement>()
  for (const row of scope.querySelectorAll<HTMLElement>(rows)) {
    if (!(field.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING) || row.closest(asides))
      continue
    const target = [...row.querySelectorAll<HTMLElement>(targets)].find(
      (candidate) => candidate.getClientRects().length > 0,
    )
    if (target) found.add(target)
  }
  return [...found]
}

const searchField = (target: EventTarget | null) =>
  target instanceof HTMLInputElement && target.type === 'search' ? target : null

export function listenResultKeys(page: Document): () => void {
  let field: HTMLInputElement | null = null
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return
    const from = searchField(event.target)
    if (from) field = from
    if (!field?.isConnected || !(event.target instanceof HTMLElement)) return
    const results = resultsOf(field)
    const index = results.indexOf(event.target)
    if (!from && index < 0) return
    const move = resultMove(event.key, index, results.length)
    if (!move) {
      if (!from && event.key === 'ArrowDown') event.preventDefault()
      return
    }
    if (event.key.length > 1) event.preventDefault()
    if (move.to === 'result') return results[move.index]?.focus()
    field.focus()
    field.setSelectionRange(field.value.length, field.value.length)
  }
  const onPointerDown = () => {
    field = null
  }
  page.addEventListener('keydown', onKeyDown)
  page.addEventListener('pointerdown', onPointerDown)
  return () => {
    page.removeEventListener('keydown', onKeyDown)
    page.removeEventListener('pointerdown', onPointerDown)
  }
}
