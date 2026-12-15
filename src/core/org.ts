export type ReportingLines = ReadonlyMap<string, string | null>

export function chainAbove(personId: string, lines: ReportingLines): string[] {
  const chain: string[] = []
  const seen = new Set<string>([personId])
  let current = lines.get(personId) ?? null
  while (current && !seen.has(current)) {
    chain.push(current)
    seen.add(current)
    current = lines.get(current) ?? null
  }
  return chain
}

export function isLeaderOf(leaderId: string, personId: string, lines: ReportingLines): boolean {
  if (leaderId === personId) return false
  return chainAbove(personId, lines).includes(leaderId)
}

export function directReports(leaderId: string, lines: ReportingLines): string[] {
  const reports: string[] = []
  for (const [personId, leader] of lines) {
    if (leader === leaderId) reports.push(personId)
  }
  return reports
}
