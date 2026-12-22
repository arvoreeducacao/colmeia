import { z } from 'zod'
import type { CoreStore } from '../core/store.js'
import type { Person } from '../core/types.js'
import type { SlackDirect } from '../slack/web-api.js'
import type { RequestBoard } from './board.js'
import type { ActionContext, ActionResult, FlowAction } from './engine.js'
import { addDays, type FlowKind, type FlowStep, parallelActions } from './model.js'

export type HandoffTarget = 'it_board' | 'leader' | 'payroll' | 'people_team' | 'person'

export type HandoffFacts = {
  name: string
  workEmail: string | null
  position: string | null
  team: string | null
  date: string | null
  firstWeek: string[]
  documents: string[]
  contractor: boolean
}

export type HandoffSpec = {
  key: string
  name: string
  kind: FlowKind
  target: HandoffTarget
  reminderDay: number | null
  after?: string
  sends?: boolean
  readyNote?: string
  title(facts: HandoffFacts): string
  body(facts: HandoffFacts, detail: string | null): string
  reminder(facts: HandoffFacts): string
}

export type HandoffDeps = {
  core: Pick<CoreStore, 'getPerson' | 'listPositions' | 'listTeams'>
  steps(requestId: string): Promise<FlowStep[]>
  roles: { holders(role: 'payroll' | 'people_team'): Promise<string[]> }
  board?: RequestBoard
  itBoard: string | null
  direct?: SlackDirect
  timeZone: string
  openBeforeDeletion?: (requestId: string) => Promise<string[]>
  linkTo?: (requestId: string) => string
}

const draftSchema = z.object({ title: z.string(), body: z.string() })
const recordName = z.object({ record: z.object({ name: z.string().trim().min(1) }) })
const outputSchema = z.object({
  draft: draftSchema,
  sentAt: z.string().nullable().optional(),
  refs: z.array(z.string()).optional(),
  remindedAt: z.string().nullable().optional(),
  leaderId: z.uuid().optional(),
})
const chosenLeader = z.object({ leaderId: z.uuid() })
export type HandoffOutput = z.infer<typeof outputSchema>

const targetLabel: Record<HandoffTarget, string> = {
  it_board: 'o TI, no quadro de pedidos',
  leader: 'a liderança, no Slack',
  payroll: 'o DP e a Adm, no Slack',
  people_team: 'Gente',
  person: 'a pessoa, no Slack',
}

export async function leaderOf(
  core: Partial<Pick<CoreStore, 'listTeams'>>,
  person: Pick<Person, 'id' | 'leaderId' | 'teamId'>,
): Promise<string | null> {
  if (person.leaderId) return person.leaderId
  if (!person.teamId || !core.listTeams) return null
  const team = (await core.listTeams()).find((candidate) => candidate.id === person.teamId)
  return team?.leadId && team.leadId !== person.id ? team.leadId : null
}

export const UNOWNED_OFFBOARDING_SYSTEMS = ['Bitwarden', 'ZumZum', 'Notion', 'Claude', 'Cursor', 'N8N']

export const LEITURA_OFFBOARDING_URL = 'https://livros.arvore.com.br/app-v2/backoffice-v2/offboarding'

const shortDate = (date: string | null) =>
  date ? `${Number(date.slice(8, 10))}/${Number(date.slice(5, 7))}` : 'data a confirmar'

const receivedSchema = z.object({
  documents: z.record(z.string(), z.object({ status: z.string() })),
})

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
    name: 'Criar as contas das ferramentas',
    kind: 'admission',
    target: 'people_team',
    reminderDay: null,
    sends: false,
    readyNote: 'Lista pronta para Gente criar as contas do pacote do cargo e aprovar aqui quando terminar.',
    title: (f) => `Contas para ${f.name}, início em ${shortDate(f.date)}`,
    body: (f, detail) =>
      [
        `${f.name} começa em ${shortDate(f.date)}${f.position ? ` como ${f.position}` : ''}${f.team ? `, no time ${f.team}` : ''}.`,
        `Criar: ${detail ?? 'as contas do pacote do cargo'}.`,
        f.workEmail
          ? `E-mail de trabalho: ${f.workEmail}.`
          : 'O e-mail de trabalho ainda não está no cadastro.',
      ].join('\n'),
    reminder: () => '',
  },
  {
    key: 'request_equipment',
    name: 'Pedir ao DP e à Adm o envio do equipamento',
    kind: 'admission',
    target: 'payroll',
    reminderDay: -3,
    title: (f) => `Equipamento para ${f.name}, início em ${shortDate(f.date)}`,
    body: (f, detail) =>
      [
        `${f.name} começa em ${shortDate(f.date)}${f.position ? ` como ${f.position}` : ''}.`,
        `Enviar: ${detail ?? 'o equipamento do cargo'}, para chegar antes do primeiro dia.`,
        'O endereço de entrega está no formulário de admissão.',
      ].join('\n'),
    reminder: (f) => `Lembrete: o equipamento de ${f.name} precisa chegar antes de ${shortDate(f.date)}.`,
  },
  {
    key: 'request_kit',
    name: 'Preparar o kit de onboarding',
    kind: 'admission',
    target: 'people_team',
    reminderDay: null,
    sends: false,
    readyNote: 'Pronto para Gente preparar o kit de onboarding e aprovar aqui quando terminar.',
    title: (f) => `Kit de onboarding para ${f.name}`,
    body: (f, detail) =>
      [
        `${f.name} começa em ${shortDate(f.date)}.`,
        `Entregar: ${detail ?? 'o kit de onboarding'}, na primeira semana.`,
      ].join('\n'),
    reminder: () => '',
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
    name: 'Tirar os acessos',
    kind: 'offboarding',
    target: 'people_team',
    reminderDay: 30,
    after: 'prepare_conversation',
    sends: false,
    readyNote:
      'Lista pronta para Gente tirar os acessos no fim do último dia, em Acessos, e aprovar aqui quando terminar.',
    title: (f) => `Fim dos acessos de ${f.name}, último dia ${shortDate(f.date)}`,
    body: (f, detail) =>
      [
        `${f.name}${f.workEmail ? ` (${f.workEmail})` : ''} tem o último dia em ${shortDate(f.date)}.`,
        `No fim do último dia: ${detail ?? 'tirar todos os acessos'}.`,
        `Sem remoção automática ainda, tirar também: ${UNOWNED_OFFBOARDING_SYSTEMS.join(', ')}.`,
        'Excluir a conta do Google 30 dias depois, com os e-mails e os arquivos do Drive já resolvidos.',
      ].join('\n'),
    reminder: (f) => `Lembrete: já faz 30 dias da saída de ${f.name}. Pode excluir a conta do Google.`,
  },
  {
    key: 'request_equipment_return',
    name: 'Pedir ao DP e à Adm a devolução do equipamento',
    kind: 'offboarding',
    target: 'payroll',
    reminderDay: 3,
    after: 'prepare_conversation',
    title: (f) => `Devolução do equipamento de ${f.name}, último dia ${shortDate(f.date)}`,
    body: (f, detail) =>
      [
        `${f.name}${f.workEmail ? ` (${f.workEmail})` : ''} tem o último dia em ${shortDate(f.date)}.`,
        `Recolher: ${detail ?? 'o computador e os equipamentos da Árvore'}.`,
      ].join('\n'),
    reminder: (f) => `Lembrete: o equipamento de ${f.name} já voltou?`,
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
  {
    key: 'inform_person',
    name: 'Contar à pessoa os próximos passos',
    kind: 'offboarding',
    target: 'person',
    reminderDay: null,
    after: 'schedule_exit_interview',
    title: (f) => `Seus próximos passos até ${shortDate(f.date)}`,
    body: (f, detail) =>
      [
        `Oi, ${f.name.split(/\s+/)[0]}. Depois da sua conversa, seguem os próximos passos até o seu último dia, ${shortDate(f.date)}.`,
        f.firstWeek.length ? `Suas reuniões:\n${f.firstWeek.join('\n')}` : null,
        'O DP e a Adm combinam com você a devolução do equipamento.',
        f.contractor
          ? 'O DP combina com você o encerramento do contrato e o último pagamento.'
          : 'Os documentos da rescisão chegam pelo DP.',
        detail ? detail : null,
        'Qualquer dúvida, fale com Gente.',
      ]
        .filter(Boolean)
        .join('\n'),
    reminder: () => '',
  },
  {
    key: 'prepare_leitura_offboarding',
    name: 'Preparar a saída na plataforma da Árvore',
    kind: 'offboarding',
    target: 'payroll',
    reminderDay: null,
    after: 'prepare_conversation',
    sends: false,
    readyNote:
      'Pronto para Gente fazer na tela de desligamento do backoffice da Leitura e aprovar aqui quando terminar.',
    title: (f) => `Saída de ${f.name} na plataforma da Árvore`,
    body: (f) =>
      [
        `${f.name} continua com acesso à Árvore depois de ${shortDate(f.date)}.`,
        `Na tela de desligamento do backoffice da Leitura, use o e-mail atual ${f.workEmail ?? 'de trabalho do cadastro'} e o e-mail pessoal que está no cadastro da Colmeia.`,
        'A tela move a pessoa para a turma Ex Galhos, troca o e-mail e tira o acesso de administração.',
        `Tela: ${LEITURA_OFFBOARDING_URL}`,
      ].join('\n'),
    reminder: () => '',
  },
  {
    key: 'prepare_health_plan',
    name: 'Preparar a inclusão no plano de saúde',
    kind: 'admission',
    target: 'payroll',
    reminderDay: 5,
    sends: false,
    title: (f) => `Plano de saúde de ${f.name}`,
    body: (f) =>
      [
        `Inclusão de ${f.name}${f.position ? `, ${f.position}` : ''}, a partir de ${shortDate(f.date)}.`,
        'Dependentes: a pessoa responde nas boas-vindas se quer incluir alguém.',
        payrollNote,
      ].join('\n'),
    reminder: (f) => `Lembrete: a inclusão de ${f.name} no plano de saúde já saiu na operadora?`,
  },
  {
    key: 'prepare_accountant_package',
    name: 'Preparar o pacote para o contador',
    kind: 'admission',
    target: 'payroll',
    reminderDay: 3,
    sends: false,
    title: (f) => `Admissão de ${f.name} para o contador`,
    body: (f) =>
      [
        `${f.name}${f.position ? `, ${f.position}` : ''}${f.team ? `, time ${f.team}` : ''}, início em ${shortDate(f.date)}.`,
        f.workEmail ? `E-mail de trabalho: ${f.workEmail}.` : null,
        f.documents.length
          ? `Documentos na Colmeia: ${f.documents.join(', ')}.`
          : 'Nenhum documento recebido ainda.',
        payrollNote,
      ]
        .filter(Boolean)
        .join('\n'),
    reminder: (f) => `Lembrete: o pacote de admissão de ${f.name} já foi para o contador?`,
  },
]

export const readyNoteOf = (spec: HandoffSpec): string =>
  spec.readyNote ??
  (spec.sends === false
    ? 'Pronto para o DP conferir e aprovar.'
    : `Pronto para mandar para ${targetLabel[spec.target]}.`)

export function pendingReadyNote(action: string | null): string | null {
  const spec = handoffSpecs.find((candidate) => candidate.key === action)
  return spec ? readyNoteOf(spec) : null
}

export const handoffActionKeys = parallelActions

const payrollNote = 'Dados a confirmar com DP.'

const ASK_AGAIN_DAYS = 3

const inWords = (items: readonly string[]) =>
  new Intl.ListFormat('pt-BR', { type: 'conjunction' }).format(items)

const keepAccount = (name: string, open: readonly string[]) =>
  `*Não exclua ainda a conta do Google de ${name}*\nJá faz 30 dias da saída, e falta ${inWords(open)}.`

const LEADER_MISSING =
  'Falta a liderança: nem o cadastro da pessoa nem o time dela têm. Escolha aqui, e o aviso sai sozinho para a liderança.'

export function createHandoffActions(deps: HandoffDeps, kind: FlowKind): FlowAction[] {
  const facts = async (ctx: ActionContext): Promise<HandoffFacts> => {
    const person = ctx.request.personId ? await deps.core.getPerson(ctx.request.personId) : undefined
    const [positions, teams, steps] = await Promise.all([
      deps.core.listPositions(),
      deps.core.listTeams(),
      deps.steps(ctx.request.id),
    ])
    const drafted = recordName.safeParse(
      steps.find((step) => step.definition.action === 'draft_record')?.output,
    )
    const meetingSteps = steps.filter((step) =>
      ['schedule_meetings', 'schedule_exit_interview'].includes(step.definition.action ?? ''),
    )
    const papers = steps.find((step) => step.definition.action === 'request_documents')
    const received = receivedSchema.safeParse(papers?.output)
    const meetings = meetingSteps
      .flatMap((step) => meetingLines.safeParse(step.output).data?.meetings ?? [])
      .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt))
    return {
      name:
        person?.name ??
        (drafted.success ? drafted.data.record.name : null) ??
        ctx.request.title.split(' · ').at(-1) ??
        ctx.request.title,
      workEmail: person?.workEmail ?? null,
      position: positions.find((p) => p.id === person?.positionId)?.title ?? null,
      team: teams.find((t) => t.id === person?.teamId)?.name ?? null,
      date: ctx.request.anchorDate,
      contractor: ctx.definition.contract === 'pj',
      firstWeek: meetings.map(
        (m) =>
          `- ${new Intl.DateTimeFormat('pt-BR', { timeZone: deps.timeZone, day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(m.startsAt))}: ${m.title}`,
      ),
      documents: received.success
        ? (papers?.definition.collects ?? [])
            .filter(
              (d) =>
                d.tier === 'personal' &&
                ['received', 'unchecked'].includes(received.data.documents[d.key]?.status ?? ''),
            )
            .map((d) => d.name)
        : [],
    }
  }

  const ready = async (ctx: ActionContext, spec: HandoffSpec): Promise<string | null> => {
    const target = spec.target
    if (spec.sends === false) return null
    if (target === 'it_board' && (!deps.board || !deps.itBoard))
      return 'O quadro de pedidos do TI não está ligado na Colmeia.'
    if (target !== 'it_board' && !deps.direct) return 'O Slack não está ligado na Colmeia.'
    if (target === 'leader' && (await receivers(ctx, 'leader')).length === 0) return LEADER_MISSING
    if ((target === 'payroll' || target === 'people_team') && (await receivers(ctx, target)).length === 0)
      return `Ninguém tem o papel de ${target === 'payroll' ? 'DP' : 'Gente'} na Colmeia para receber no Slack.`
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
    if (target === 'people_team') return deps.roles.holders('people_team')
    if (target === 'person') return ctx.request.personId ? [ctx.request.personId] : []
    const person = ctx.request.personId ? await deps.core.getPerson(ctx.request.personId) : undefined
    const leaderId = person ? await leaderOf(deps.core, person) : null
    if (leaderId) return [leaderId]
    const chosen = chosenLeader.safeParse(ctx.step.output)
    return chosen.success ? [chosen.data.leaderId] : []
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
          const open =
            spec.key === 'request_revoke' ? ((await deps.openBeforeDeletion?.(ctx.request.id)) ?? []) : []
          if (open.length > 0) {
            const link = deps.linkTo?.(ctx.request.id)
            await dm(
              await receivers(ctx, spec.target),
              `${keepAccount(f.name, open)}${link ? `\n<${link}|Abrir o desligamento>` : ''}`,
            )
            return {
              status: 'waiting',
              note: `Ainda não exclua a conta do Google. Falta ${inWords(open)}.`,
              output: previous.data,
              wakeAt: morning(addDays(ctx.now.toISOString().slice(0, 10), ASK_AGAIN_DAYS), deps.timeZone),
            }
          }
          const text = spec.reminder(f)
          let reached = true
          if (spec.target === 'it_board') {
            const card = previous.data.refs?.[0]
            if (card && deps.board) await deps.board.note(card, text)
          } else reached = (await dm(await receivers(ctx, spec.target), text)).length > 0
          return {
            status: 'done',
            note: reached
              ? `Lembrete mandado para ${spec.target === 'people_team' ? 'Gente, no Slack' : targetLabel[spec.target]}.`
              : 'O lembrete não chegou a ninguém no Slack.',
            output: { ...previous.data, remindedAt: ctx.now.toISOString() },
          }
        }
        if (spec.after) {
          const before = (await deps.steps(ctx.request.id)).find(
            (step) =>
              step.definition.action === spec.after && step.status !== 'done' && step.status !== 'skipped',
          )
          if (before) {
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
        const blocked = await ready(ctx, spec)
        if (blocked === LEADER_MISSING) {
          return {
            status: 'waiting',
            note: LEADER_MISSING,
            output: { missing: 'leader' },
            wakeAt: new Date(ctx.now.getTime() + 60 * 60 * 1000),
          }
        }
        if (blocked) {
          return {
            status: 'waiting',
            note:
              spec.target === 'it_board'
                ? 'O pedido vai sozinho para o quadro do TI quando ele for ligado na Colmeia. Até lá, copie o texto abaixo, mande ao TI e marque como feito.'
                : `${blocked} Copie o texto abaixo, mande à mão e marque como feito.`,
            output: { draft, sentAt: null },
          }
        }
        const chosen = chosenLeader.safeParse(ctx.step.output)
        return {
          status: 'done',
          note: readyNoteOf(spec),
          output: { draft, sentAt: null, ...(chosen.success ? { leaderId: chosen.data.leaderId } : {}) },
        }
      },
      async approved(ctx): Promise<Partial<ActionResult> | undefined> {
        const parsed = outputSchema.safeParse(ctx.step.output)
        if (!parsed.success) return undefined
        const { draft } = parsed.data
        let refs: string[] = []
        if (spec.sends === false) refs = []
        else if (spec.target === 'it_board') {
          if (!deps.board || !deps.itBoard) return undefined
          const card = await deps.board.open({
            board: deps.itBoard,
            title: draft.title,
            description: draft.body,
          })
          refs = [card.id]
        } else {
          refs = await dm(await receivers(ctx, spec.target), `*${draft.title}*\n${draft.body}`)
          if (refs.length === 0) {
            return {
              status: 'waiting',
              note: 'A mensagem não chegou a ninguém no Slack. Copie o texto abaixo, mande à mão e marque como feito.',
              output: { draft, sentAt: null },
              wakeAt: null,
            }
          }
        }
        const output: HandoffOutput = {
          draft,
          sentAt: ctx.now.toISOString(),
          refs,
          ...(parsed.data.leaderId ? { leaderId: parsed.data.leaderId } : {}),
        }
        const wakeAt = reminderAt(spec, ctx)
        const sent = spec.sends === false ? 'Aprovado.' : `Mandado para ${targetLabel[spec.target]}.`
        if (!wakeAt) return { note: sent, output }
        return {
          status: 'waiting',
          note: `${sent} Lembro em ${shortDate(wakeAt.toISOString().slice(0, 10))}.`,
          output,
          wakeAt,
        }
      },
    }))
}
