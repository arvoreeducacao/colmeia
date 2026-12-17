import { z } from 'zod'
import type { CoreStore } from '../core/store.js'
import type { SlackDirect } from '../slack/web-api.js'
import type { RequestBoard } from './board.js'
import type { ActionContext, ActionResult, FlowAction } from './engine.js'
import { addDays, type FlowKind, type FlowStep, parallelActions } from './model.js'

export type HandoffTarget = 'it_board' | 'leader' | 'payroll'

export type HandoffFacts = {
  name: string
  workEmail: string | null
  position: string | null
  team: string | null
  date: string | null
  firstWeek: string[]
}

export type HandoffSpec = {
  key: string
  name: string
  kind: FlowKind
  target: HandoffTarget
  reminderDay: number | null
  after?: string
  title(facts: HandoffFacts): string
  body(facts: HandoffFacts, detail: string | null): string
  reminder(facts: HandoffFacts): string
}

export type HandoffDeps = {
  core: Pick<CoreStore, 'getPerson' | 'listPositions' | 'listTeams'>
  steps(requestId: string): Promise<FlowStep[]>
  roles: { holders(role: 'payroll'): Promise<string[]> }
  board?: RequestBoard
  itBoard: string | null
  direct?: SlackDirect
  timeZone: string
}

const draftSchema = z.object({ title: z.string(), body: z.string() })
const outputSchema = z.object({
  draft: draftSchema,
  sentAt: z.string().nullable().optional(),
  refs: z.array(z.string()).optional(),
  remindedAt: z.string().nullable().optional(),
})
export type HandoffOutput = z.infer<typeof outputSchema>

const targetLabel: Record<HandoffTarget, string> = {
  it_board: 'o TI, no quadro de pedidos',
  leader: 'a liderança, no Slack',
  payroll: 'o DP, no Slack',
}

const shortDate = (date: string | null) =>
  date ? `${Number(date.slice(8, 10))}/${Number(date.slice(5, 7))}` : 'data a confirmar'

const meetingLines = z.object({
  meetings: z.array(z.object({ title: z.string(), startsAt: z.string() })),
})

const morning = (date: string, timeZone: string) => {
  const probe = new Date(`${date}T12:00:00Z`)
  const local = new Date(probe.toLocaleString('en-US', { timeZone }))
  const offset = probe.getTime() - local.getTime()
  return new Date(new Date(`${date}T09:00:00Z`).getTime() + offset)
}

export const handoffSpecs: readonly HandoffSpec[] = [
  {
    key: 'request_accounts',
    name: 'Pedir as contas ao TI',
    kind: 'admission',
    target: 'it_board',
    reminderDay: -2,
    title: (f) => `Contas para ${f.name}, início em ${shortDate(f.date)}`,
    body: (f, detail) =>
      [
        `${f.name} começa em ${shortDate(f.date)}${f.position ? ` como ${f.position}` : ''}${f.team ? `, no time ${f.team}` : ''}.`,
        `Criar: ${detail ?? 'as contas do pacote do cargo'}.`,
        f.workEmail
          ? `E-mail de trabalho: ${f.workEmail}.`
          : 'O e-mail de trabalho ainda não está no cadastro.',
      ].join('\n'),
    reminder: (f) => `Lembrete: ${f.name} começa em ${shortDate(f.date)}. As contas já estão prontas?`,
  },
  {
    key: 'request_equipment',
    name: 'Pedir o envio do equipamento',
    kind: 'admission',
    target: 'it_board',
    reminderDay: -3,
    title: (f) => `Equipamento para ${f.name}, início em ${shortDate(f.date)}`,
    body: (f, detail) =>
      [
        `${f.name} começa em ${shortDate(f.date)}${f.position ? ` como ${f.position}` : ''}.`,
        `Enviar: ${detail ?? 'o equipamento do cargo'}, para chegar antes do primeiro dia.`,
        'O endereço de entrega está no cadastro da pessoa; Gente confirma ao aprovar.',
      ].join('\n'),
    reminder: (f) => `Lembrete: o equipamento de ${f.name} precisa chegar antes de ${shortDate(f.date)}.`,
  },
  {
    key: 'request_kit',
    name: 'Pedir a entrega do kit',
    kind: 'admission',
    target: 'it_board',
    reminderDay: 4,
    title: (f) => `Kit de onboarding para ${f.name}`,
    body: (f, detail) =>
      [
        `${f.name} começa em ${shortDate(f.date)}.`,
        `Entregar: ${detail ?? 'o kit de onboarding'}, na primeira semana.`,
      ].join('\n'),
    reminder: (f) => `Lembrete: o kit de ${f.name} deveria ter chegado nesta semana.`,
  },
  {
    key: 'brief_leader',
    name: 'Avisar a liderança da chegada',
    kind: 'admission',
    target: 'leader',
    reminderDay: null,
    title: (f) => `Chegada de ${f.name}`,
    body: (f, detail) =>
      [
        `${f.name} começa em ${shortDate(f.date)}${f.position ? ` como ${f.position}` : ''}${f.team ? `, no seu time ${f.team}` : ''}.`,
        f.firstWeek.length ? `Primeira semana:\n${f.firstWeek.join('\n')}` : null,
        detail ? `Para preparar: ${detail}.` : null,
      ]
        .filter(Boolean)
        .join('\n'),
    reminder: () => '',
  },
  {
    key: 'request_revoke',
    name: 'Pedir ao TI o fim dos acessos',
    kind: 'offboarding',
    target: 'it_board',
    reminderDay: 30,
    after: 'prepare_conversation',
    title: (f) => `Fim dos acessos de ${f.name}, último dia ${shortDate(f.date)}`,
    body: (f, detail) =>
      [
        `${f.name}${f.workEmail ? ` (${f.workEmail})` : ''} tem o último dia em ${shortDate(f.date)}.`,
        `No fim do último dia: ${detail ?? 'revogar todos os acessos'}.`,
        'Excluir o Gmail 30 dias depois, com o Google Drive já transferido.',
      ].join('\n'),
    reminder: (f) => `Lembrete: hoje faz 30 dias da saída de ${f.name}. Pode excluir o Gmail.`,
  },
  {
    key: 'request_benefits_end',
    name: 'Pedir ao DP o fim dos benefícios',
    kind: 'offboarding',
    target: 'payroll',
    reminderDay: 3,
    after: 'prepare_conversation',
    title: (f) => `Benefícios e app da Árvore de ${f.name}`,
    body: (f, detail) =>
      [
        `${f.name} tem o último dia em ${shortDate(f.date)}.`,
        `Pedido: ${detail ?? 'cancelar os benefícios'}.`,
      ].join('\n'),
    reminder: (f) => `Lembrete: os benefícios e o app da Árvore de ${f.name} já foram encerrados?`,
  },
]

export const handoffActionKeys = parallelActions

export function createHandoffActions(deps: HandoffDeps, kind: FlowKind): FlowAction[] {
  const facts = async (ctx: ActionContext): Promise<HandoffFacts> => {
    const person = ctx.request.personId ? await deps.core.getPerson(ctx.request.personId) : undefined
    const [positions, teams, steps] = await Promise.all([
      deps.core.listPositions(),
      deps.core.listTeams(),
      deps.steps(ctx.request.id),
    ])
    const week = steps.find((step) => step.definition.action === 'schedule_meetings')
    const meetings = meetingLines.safeParse(week?.output)
    return {
      name: person?.name ?? ctx.request.title.split(' · ').at(-1) ?? ctx.request.title,
      workEmail: person?.workEmail ?? null,
      position: positions.find((p) => p.id === person?.positionId)?.title ?? null,
      team: teams.find((t) => t.id === person?.teamId)?.name ?? null,
      date: ctx.request.anchorDate,
      firstWeek: meetings.success
        ? meetings.data.meetings.map(
            (m) =>
              `- ${new Intl.DateTimeFormat('pt-BR', { timeZone: deps.timeZone, day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(m.startsAt))}: ${m.title}`,
          )
        : [],
    }
  }

  const ready = async (ctx: ActionContext, target: HandoffTarget): Promise<string | null> => {
    if (target === 'it_board' && (!deps.board || !deps.itBoard))
      return 'O quadro de pedidos do TI não está ligado na Colmeia.'
    if (target !== 'it_board' && !deps.direct) return 'O Slack não está ligado na Colmeia.'
    if (target === 'leader') {
      const person = ctx.request.personId ? await deps.core.getPerson(ctx.request.personId) : undefined
      if (!person?.leaderId) return 'A pessoa ainda não tem liderança no cadastro.'
    }
    return null
  }

  const dm = async (personIds: readonly string[], text: string): Promise<string[]> => {
    const refs: string[] = []
    for (const id of personIds) {
      const person = await deps.core.getPerson(id)
      const user =
        person && deps.direct ? await deps.direct.userByEmail(person.workEmail.toLowerCase()) : null
      if (!user || !deps.direct) continue
      const posted = await deps.direct.direct(user, { text })
      refs.push(`${posted.channel}:${posted.ts}`)
    }
    return refs
  }

  const receivers = async (ctx: ActionContext, target: HandoffTarget): Promise<string[]> => {
    if (target === 'payroll') return deps.roles.holders('payroll')
    const person = ctx.request.personId ? await deps.core.getPerson(ctx.request.personId) : undefined
    return person?.leaderId ? [person.leaderId] : []
  }

  const reminderAt = (spec: HandoffSpec, ctx: ActionContext): Date | null => {
    if (spec.reminderDay === null || !ctx.request.anchorDate) return null
    const at = morning(addDays(ctx.request.anchorDate, spec.reminderDay), deps.timeZone)
    return at > ctx.now ? at : null
  }

  return handoffSpecs
    .filter((spec) => spec.kind === kind)
    .map((spec) => ({
      key: spec.key,
      name: spec.name,
      async run(ctx: ActionContext): Promise<ActionResult> {
        const previous = outputSchema.safeParse(ctx.step.output)
        if (previous.success && previous.data.sentAt) {
          const f = await facts(ctx)
          const text = spec.reminder(f)
          if (spec.target === 'it_board') {
            const card = previous.data.refs?.[0]
            if (card && deps.board) await deps.board.note(card, text)
          } else await dm(await receivers(ctx, spec.target), text)
          return {
            status: 'done',
            note: `Lembrete mandado para ${targetLabel[spec.target]}.`,
            output: { ...previous.data, remindedAt: ctx.now.toISOString() },
          }
        }
        if (spec.after) {
          const before = (await deps.steps(ctx.request.id)).find(
            (step) => step.definition.action === spec.after,
          )
          if (before && before.status !== 'done' && before.status !== 'skipped') {
            return {
              status: 'waiting',
              note: `Espera ${before.definition.name.toLowerCase()} para preparar o pedido.`,
              wakeAt: new Date(ctx.now.getTime() + 60 * 60 * 1000),
            }
          }
        }
        if (!ctx.step.approval) {
          return {
            status: 'waiting',
            note: 'Esta etapa manda mensagem para fora e precisa da aprovação de Gente no modelo.',
          }
        }
        const f = await facts(ctx)
        const draft = { title: spec.title(f), body: spec.body(f, ctx.step.definition.detail) }
        const blocked = await ready(ctx, spec.target)
        if (blocked) {
          return {
            status: 'waiting',
            note: `${blocked} Mande à mão o texto abaixo e conclua esta etapa.`,
            output: { draft, sentAt: null },
          }
        }
        return {
          status: 'done',
          note: `Pronto para mandar a ${targetLabel[spec.target]}.`,
          output: { draft, sentAt: null },
        }
      },
      async approved(ctx): Promise<Partial<ActionResult> | undefined> {
        const parsed = outputSchema.safeParse(ctx.step.output)
        if (!parsed.success) return undefined
        const { draft } = parsed.data
        let refs: string[] = []
        if (spec.target === 'it_board') {
          if (!deps.board || !deps.itBoard) return undefined
          const card = await deps.board.open({
            board: deps.itBoard,
            title: draft.title,
            description: draft.body,
          })
          refs = [card.id]
        } else {
          refs = await dm(await receivers(ctx, spec.target), `*${draft.title}*\n${draft.body}`)
        }
        const output: HandoffOutput = { draft, sentAt: ctx.now.toISOString(), refs }
        const wakeAt = reminderAt(spec, ctx)
        if (!wakeAt) return { note: `Mandado para ${targetLabel[spec.target]}.`, output }
        return {
          status: 'waiting',
          note: `Mandado para ${targetLabel[spec.target]}. Lembro em ${shortDate(wakeAt.toISOString().slice(0, 10))}.`,
          output,
          wakeAt,
        }
      },
    }))
}
