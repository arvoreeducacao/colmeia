export const sourceLabels: Record<string, string> = {
  careers_page: 'página de vagas',
  linkedin: 'LinkedIn',
  indeed: 'Indeed',
  instagram: 'Instagram',
  whatsapp: 'WhatsApp',
  other_site: 'outro site',
  referral: 'indicação',
  sourcing: 'busca da IA',
}

export type OpeningSources = { total: number; sources: { source: string; count: number }[] }

export function sourcesOf(counts: ReadonlyMap<string, number>): OpeningSources {
  const grouped = new Map<string, number>()
  let total = 0
  for (const [source, count] of counts) {
    const key = Object.hasOwn(sourceLabels, source) ? source : 'other'
    grouped.set(key, (grouped.get(key) ?? 0) + count)
    total += count
  }
  const sources = [...grouped]
    .map(([source, count]) => ({ source, count }))
    .sort((a, b) => b.count - a.count || a.source.localeCompare(b.source))
  return { total, sources }
}
