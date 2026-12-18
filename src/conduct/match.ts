export const MATCH_WINDOW = 30

export function matchAlerts(
  before: readonly { id: string; atSecond: number }[],
  after: readonly number[],
  window = MATCH_WINDOW,
): (string | null)[] {
  const taken = new Set<string>()
  const pairs = after
    .flatMap((at, index) =>
      before.map((alert) => ({ index, alert, distance: Math.abs(alert.atSecond - at) })),
    )
    .filter((pair) => pair.distance <= window)
    .sort((a, b) => a.distance - b.distance || a.index - b.index)
  const matched: (string | null)[] = after.map(() => null)
  for (const pair of pairs) {
    if (matched[pair.index] !== null || taken.has(pair.alert.id)) continue
    matched[pair.index] = pair.alert.id
    taken.add(pair.alert.id)
  }
  return matched
}
