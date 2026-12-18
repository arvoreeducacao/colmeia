export type AgendaFacts = {
  plan: { actionsTotal: number; actionsDone: number; nextDueOn: string | null } | null
  goals: readonly {
    title: string
    progress: number
    confidence: 'on_track' | 'at_risk' | 'off_track' | null
  }[]
  sharedFeedback: number
}

export type AgendaSource = { agendaOf(personId: string): Promise<string[]> }

const shortDate = (date: string) => `${date.slice(8, 10)}/${date.slice(5, 7)}`

const risk = { off_track: 0, at_risk: 1, on_track: 2 } as const

export function agendaLines(facts: AgendaFacts): string[] {
  const lines: string[] = []
  if (facts.plan && facts.plan.actionsTotal > facts.plan.actionsDone) {
    const open = facts.plan.actionsTotal - facts.plan.actionsDone
    const next = facts.plan.nextDueOn ? `, a próxima vence em ${shortDate(facts.plan.nextDueOn)}` : ''
    lines.push(
      `PDI: ${open} de ${facts.plan.actionsTotal} ${open === 1 ? 'ação aberta' : 'ações abertas'}${next}`,
    )
  } else if (!facts.plan) lines.push('PDI: ainda não há um plano ativo; vale combinar os próximos passos')
  const goals = [...facts.goals]
    .sort((a, b) => risk[a.confidence ?? 'on_track'] - risk[b.confidence ?? 'on_track'])
    .slice(0, 2)
  for (const goal of goals) {
    const flag =
      goal.confidence === 'off_track' ? ', fora do rumo' : goal.confidence === 'at_risk' ? ', em risco' : ''
    lines.push(`Meta "${goal.title}": ${goal.progress}%${flag}`)
  }
  if (facts.sharedFeedback > 0)
    lines.push(
      facts.sharedFeedback === 1
        ? 'Um feedback recente que a pessoa compartilhou com você'
        : `${facts.sharedFeedback} feedbacks recentes que a pessoa compartilhou com você`,
    )
  lines.push('Como está a carga de trabalho e o que pode ajudar')
  return lines
}
