import type { CoreStore } from '../core/store.js'
import { PENDING_PAGE, type PhoneNotifier } from '../phone/notices.js'
import type { HandlerResult, SlackRequestHandler } from '../slack/door.js'
import type { SlackThreads } from '../slack/threads.js'
import type { SlackBlock, SlackDirect, SlackMessage } from '../slack/web-api.js'
import { type ApprovalDeliveryStore, deliveryChannel, sendsDirect } from './approval-delivery.js'
import { RecruitingError } from './context.js'
import type { RecruitingServices } from './services.js'
import type { Opening } from './types.js'

const PREFIX = 'opening-approval:'
const WAITING = ['awaiting_approval', 'changes_requested']

const escapeText = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const money = (value: number) => `R$ ${value.toLocaleString('pt-BR')}`
const workplaceNames = { remote: 'remoto', hybrid: 'híbrido', onsite: 'presencial' } as const

const plural = (count: number, one: string, other: string) => `${count} ${count === 1 ? one : other}`

export function cardLines(opening: Opening): string[] {
  const draft = opening.draft
  const lines: string[] = []
  const head = [
    opening.teamName ? `Área: ${escapeText(opening.teamName)}` : null,
    draft ? plural(draft.headcount, 'vaga', 'vagas') : null,
    draft?.level ? `Nível: ${escapeText(draft.level)}` : null,
  ].filter(Boolean)
  if (head.length) lines.push(head.join(' · '))
  if (!draft) return lines
  const pay = draft.pay
    ? `Faixa: ${draft.pay.max ? `${money(draft.pay.min)} a ${money(draft.pay.max)}` : money(draft.pay.min)}${draft.pay.commission ? ' mais comissão' : ''}`
    : null
  const where = `Onde: ${[workplaceNames[draft.workplace.mode], draft.workplace.city].filter(Boolean).join(' em ')}`
  lines.push([pay, where].filter(Boolean).join(' · '))
  if (draft.urgency) lines.push(`Urgência: ${escapeText(draft.urgency)}`)
  if (draft.affirmative === true)
    lines.push(
      `Vaga afirmativa: sim${draft.affirmativeGroup ? `, ${escapeText(draft.affirmativeGroup)}` : ''}`,
    )
  if (draft.affirmative === false) lines.push('Vaga afirmativa: não')
  if (draft.notes) lines.push(`Observações: ${escapeText(draft.notes)}`)
  return lines
}

export const approvalText = {
  intro: (requester: string) =>
    `${escapeText(requester)} pediu uma vaga e o rascunho está pronto para você aprovar.`,
  approve: 'Aprovar',
  changes: 'Pedir ajuste',
  seeOpening: 'Ver o rascunho na Colmeia',
  approved: 'Você aprovou. A vaga está aberta, e a IA começou a triagem e a busca de pessoas.',
  askReason: 'Escreva aqui, numa mensagem só, o que ajustar no rascunho.',
  changesSent: 'Pedi o ajuste. A IA refaz o rascunho e um cartão novo chega aqui.',
  useButtons: 'Use os botões do cartão para aprovar ou pedir ajuste.',
  openedElsewhere: (title: string) => `A vaga *${escapeText(title)}* foi aprovada na Colmeia.`,
  changedElsewhere: (title: string) =>
    `Pediram ajuste no rascunho de *${escapeText(title)}*. Um cartão novo chega quando a IA refizer.`,
  channelIntro: (requester: string) =>
    `${escapeText(requester)} pediu uma vaga e o rascunho está pronto para o time de Gente aprovar.`,
  channelHint: 'Quem for cuidar da vaga avisa aqui na conversa.',
  approvedBy: (name: string) =>
    `Aprovada por ${escapeText(name)}. A vaga está aberta, e a IA começou a triagem.`,
  askReasonOf: (name: string) =>
    `${escapeText(name)}, escreva aqui na conversa, numa mensagem só, o que ajustar no rascunho.`,
  changesBy: (name: string) =>
    `${escapeText(name)} pediu ajuste. A IA refaz o rascunho e um cartão novo chega aqui.`,
  approvedOnSite: 'Aprovada na Colmeia. A vaga está aberta.',
  changesOnSite: 'Pediram ajuste na Colmeia. Um cartão novo chega quando a IA refizer o rascunho.',
  closedOnSite: 'Essa vaga saiu da fila de aprovação.',
  decided: 'Essa vaga já foi decidida.',
  onlyPeople: 'Só o time de Gente aprova vaga.',
}

type Ref = { openingId: string; personId: string; round: number }

const CHANNEL = 'channel'

const refOf = (ref: Ref) => `${PREFIX}${ref.openingId}:${ref.personId}:${ref.round}`

const inChannel = (ref: Ref) => ref.personId === CHANNEL

const REASON = 'reason:'

function parseRef(subjectRef: string): Ref | null {
  const [openingId, personId, round] = subjectRef.slice(PREFIX.length).split(':')
  if (!openingId || !personId || !round || !/^\d+$/.test(round)) return null
  return { openingId, personId, round: Number(round) }
}

export type OpeningApprovalDeps = {
  services: RecruitingServices
  core: Pick<CoreStore, 'listPeople' | 'getPerson'>
  direct: SlackDirect
  threads: SlackThreads
  roles: { holders(role: 'people_team'): Promise<string[]> }
  baseUrl: string
  delivery: ApprovalDeliveryStore
  phone?: PhoneNotifier
}

export class OpeningApprovalSlack {
  private timer: NodeJS.Timeout | null = null
  private running = false

  constructor(private readonly deps: OpeningApprovalDeps) {}

  private get store() {
    return this.deps.services.context.deps.store
  }

  private async round(openingId: string): Promise<number> {
    const approvals = await this.deps.services.context.deps.flows.listApprovals(`opening:${openingId}`)
    return approvals.filter((approval) => approval.decision === 'rejected').length
  }

  private link(opening: Opening) {
    return `<${this.deps.baseUrl.replace(/\/$/, '')}/openings/${opening.id}|${approvalText.seeOpening}>`
  }

  private async nameOf(personId: string): Promise<string> {
    return (await this.deps.core.getPerson(personId))?.name ?? 'Alguém do time de Gente'
  }

  private closedCard(opening: Opening, line: string): SlackMessage {
    return { text: `*${escapeText(opening.title)}*\n${line}` }
  }

  async card(opening: Opening, subjectRef: string, channel = false): Promise<SlackMessage> {
    const requester = await this.deps.core.getPerson(opening.requestedBy)
    const manager =
      opening.hiringManagerId === opening.requestedBy
        ? requester
        : await this.deps.core.getPerson(opening.hiringManagerId)
    const lines = [`*${escapeText(opening.title)}*`, ...cardLines(opening)]
    if (manager && manager.id !== requester?.id) lines.splice(1, 0, `Liderança: ${escapeText(manager.name)}`)
    const who = requester?.name ?? manager?.name ?? 'A liderança'
    const intro = channel ? approvalText.channelIntro(who) : approvalText.intro(who)
    const blocks: SlackBlock[] = [
      { type: 'section', text: { type: 'mrkdwn', text: `${intro}\n\n${lines.join('\n')}` } },
      {
        type: 'actions',
        block_id: 'opening_approval',
        elements: [
          {
            type: 'button',
            action_id: 'approve',
            style: 'primary',
            text: { type: 'plain_text', text: approvalText.approve },
            value: JSON.stringify({ ref: subjectRef, choice: 'approve' }),
          },
          {
            type: 'button',
            action_id: 'changes',
            text: { type: 'plain_text', text: approvalText.changes },
            value: JSON.stringify({ ref: subjectRef, choice: 'changes' }),
          },
        ],
      },
      {
        type: 'context',
        elements: [
          {
            type: 'mrkdwn',
            text: channel ? `${this.link(opening)} · ${approvalText.channelHint}` : this.link(opening),
          },
        ],
      },
    ]
    return { text: `${intro}\n${lines.join('\n')}`, blocks }
  }

  async announce(): Promise<number> {
    const openings = await this.store.listOpenings({ status: 'awaiting_approval' })
    if (openings.length === 0) return 0
    const delivery = await this.deps.delivery.get()
    const channel = deliveryChannel(delivery)
    let sent = channel ? await this.announceInChannel(openings, channel.id) : 0
    if (sendsDirect(delivery)) sent += await this.announceDirect(openings)
    return sent
  }

  private async announceInChannel(openings: Opening[], channel: string): Promise<number> {
    let sent = 0
    for (const opening of openings) {
      const round = await this.round(opening.id)
      const subjectRef = refOf({ openingId: opening.id, personId: CHANNEL, round })
      if (await this.deps.threads.bySubject(subjectRef)) continue
      const claimed = await this.deps.threads.claim({
        subjectRef,
        slackUser: channel,
        personId: opening.requestedBy,
        notifiedStatus: 'card',
      })
      if (!claimed) continue
      try {
        const posted = await this.deps.direct.direct(channel, await this.card(opening, subjectRef, true))
        await this.deps.threads.place(subjectRef, posted.channel, posted.ts)
        sent += 1
      } catch (error) {
        await this.deps.threads.unlink(subjectRef)
        throw error
      }
    }
    return sent
  }

  private async announceDirect(openings: Opening[]): Promise<number> {
    const holders = new Set(await this.deps.roles.holders('people_team'))
    const people = (await this.deps.core.listPeople()).filter(
      (person) => holders.has(person.id) && person.status !== 'offboarded' && person.workEmail,
    )
    let sent = 0
    for (const opening of openings) {
      const round = await this.round(opening.id)
      for (const person of people) {
        const subjectRef = refOf({ openingId: opening.id, personId: person.id, round })
        if (await this.deps.threads.bySubject(subjectRef)) continue
        const slackUser = await this.deps.direct.userByEmail(person.workEmail.toLowerCase())
        if (!slackUser) continue
        const claimed = await this.deps.threads.claim({
          subjectRef,
          slackUser,
          personId: person.id,
          notifiedStatus: 'card',
        })
        if (!claimed) continue
        try {
          const posted = await this.deps.direct.direct(slackUser, await this.card(opening, subjectRef))
          void this.deps.phone?.({ ref: subjectRef, email: person.workEmail, path: PENDING_PAGE })
          await this.deps.threads.place(subjectRef, posted.channel, posted.ts)
          sent += 1
        } catch (error) {
          await this.deps.threads.unlink(subjectRef)
          throw error
        }
      }
    }
    return sent
  }

  start(intervalMs = 60 * 1000): void {
    if (this.timer) return
    const run = () => {
      if (this.running) return
      this.running = true
      this.announce()
        .catch((error: unknown) =>
          console.error('opening approval cards failed', error instanceof Error ? error.message : error),
        )
        .finally(() => {
          this.running = false
        })
    }
    this.timer = setInterval(run, intervalMs)
    this.timer.unref()
    run()
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
  }

  handler(): SlackRequestHandler {
    const closed = (text: string | null, replace?: SlackMessage): HandlerResult => ({
      status: 'closed',
      messages: text ? [{ text }] : [],
      ...(replace ? { replace } : {}),
    })
    const stillWaiting = async (ref: Ref) => {
      const opening = await this.store.getOpening(ref.openingId)
      if (!opening || !WAITING.includes(opening.status)) return null
      return (await this.round(ref.openingId)) === ref.round ? opening : null
    }
    return {
      kind: null,
      prefix: PREFIX,
      start: async () => {
        throw new Error('opening approval cards start from Colmeia')
      },
      choose: async (viewer, subjectRef, choice) => {
        const ref = parseRef(subjectRef)
        if (!ref || (!inChannel(ref) && ref.personId !== viewer.personId))
          return { status: 'card', messages: [] }
        const opening = await stillWaiting(ref)
        if (!opening) return closed(approvalText.decided)
        if (choice === 'approve') {
          await this.deps.services.openings.decideOpening(viewer, opening.id, { decision: 'approve' })
          const line = inChannel(ref)
            ? approvalText.approvedBy(await this.nameOf(viewer.personId))
            : approvalText.approved
          return closed(null, this.closedCard(opening, line))
        }
        if (choice === 'changes' && inChannel(ref))
          return {
            status: `${REASON}${viewer.personId}`,
            messages: [{ text: approvalText.askReasonOf(await this.nameOf(viewer.personId)) }],
          }
        if (choice === 'changes') return { status: 'reason', messages: [{ text: approvalText.askReason }] }
        return { status: 'card', messages: [] }
      },
      reply: async (viewer, subjectRef, text) => {
        const ref = parseRef(subjectRef)
        const thread = await this.deps.threads.bySubject(subjectRef)
        const status = thread?.notifiedStatus ?? 'card'
        if (ref && inChannel(ref)) {
          if (status !== `${REASON}${viewer.personId}`) return { status, messages: [] }
          const opening = await stillWaiting(ref)
          if (!opening) return closed(approvalText.decided)
          await this.deps.services.openings.decideOpening(viewer, opening.id, {
            decision: 'request_changes',
            reason: text,
          })
          const line = approvalText.changesBy(await this.nameOf(viewer.personId))
          return closed(null, this.closedCard(opening, line))
        }
        if (!ref || ref.personId !== viewer.personId) return { status, messages: [] }
        if (status !== 'reason') return { status, messages: [{ text: approvalText.useButtons }] }
        const opening = await stillWaiting(ref)
        if (!opening) return closed(approvalText.decided)
        await this.deps.services.openings.decideOpening(viewer, opening.id, {
          decision: 'request_changes',
          reason: text,
        })
        return closed(approvalText.changesSent)
      },
      update: async (subjectRef, notified) => {
        if (notified === 'closed') return null
        const ref = parseRef(subjectRef)
        if (!ref) return closed(null)
        if (await stillWaiting(ref)) return null
        const opening = await this.store.getOpening(ref.openingId)
        if (inChannel(ref)) {
          if (!opening) return closed(null)
          const line =
            opening.status === 'open'
              ? approvalText.approvedOnSite
              : WAITING.includes(opening.status)
                ? approvalText.changesOnSite
                : approvalText.closedOnSite
          return closed(null, this.closedCard(opening, line))
        }
        if (opening?.status === 'open') return closed(approvalText.openedElsewhere(opening.title))
        if (opening && WAITING.includes(opening.status))
          return closed(approvalText.changedElsewhere(opening.title))
        return closed(null)
      },
      awaitingReply: async (subjectRef) => {
        const thread = await this.deps.threads.bySubject(subjectRef)
        return thread?.notifiedStatus === 'reason'
      },
      failure: (error) => {
        if (!(error instanceof RecruitingError)) return null
        if (error.code === 'forbidden') return { text: approvalText.onlyPeople }
        if (error.code === 'invalid_state') return { text: approvalText.decided }
        return null
      },
    }
  }
}
