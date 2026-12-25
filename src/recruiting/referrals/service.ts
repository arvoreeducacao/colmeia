import type { CoreStore } from '../../core/store.js'
import type { Viewer } from '../../core/types.js'
import { isPeopleTeam } from '../../flows/policy.js'
import type { Stage } from '../../flows/types.js'
import { RecruitingError } from '../context.js'
import type { CandidateMessenger } from '../ports.js'
import type { RecruitingStore } from '../store.js'
import type { Opening } from '../types.js'
import type { ReferralRow, ReferralStore } from './store.js'

export type ReferralState = 'invited' | 'active' | 'stopped' | 'hired' | 'withdrawn'

export type ReferralView = {
  id: string
  name: string
  openingId: string
  openingTitle: string
  teamName: string | null
  invitedAt: string
  linkSentAt: string | null
  state: ReferralState
  stage: string | null
  step: number
  steps: number
  at: string | null
  feedbackSent: boolean
}

export type ReferralNews =
  | { kind: 'moved'; referrerId: string; candidateName: string; openingTitle: string; stage: string }
  | {
      kind: 'stopped'
      referrerId: string
      candidateName: string
      openingTitle: string
      stage: string
      at: string
      feedbackSent: boolean
    }
  | { kind: 'hired'; referrerId: string; candidateName: string; openingTitle: string }

export type ReferralNewsListener = (news: ReferralNews) => Promise<boolean>

export type ReferralFunnel = {
  openingId: string
  title: string
  teamName: string | null
  referrals: number
  applied: number
  passedScreening: number
  reachedInterview: number
  hired: number
}

const STOP_WAIT_MS = 3 * 24 * 60 * 60 * 1000

const referable = (opening: Opening | undefined): opening is Opening =>
  !!opening && opening.status === 'open' && opening.listed && !!opening.slug && !!opening.draft

const stageIndex = (stages: Stage[], key: string | null) =>
  key ? stages.findIndex((s) => s.key === key) : -1

const firstInterview = (stages: Stage[]) => stages.findIndex((stage) => stage.owner !== 'agent')

export function stateOf(row: ReferralRow): string {
  if (!row.applicationId || !row.status) return 'invited'
  if (row.status === 'hired') return 'closed:hired'
  if (row.status === 'withdrawn') return 'closed:withdrawn'
  if (row.status === 'rejected') return 'closed:rejected'
  return `stage:${row.stage}`
}

export function viewOf(row: ReferralRow, opening: Opening | undefined): ReferralView {
  const stages = opening?.stages ?? []
  const stopped = row.status === 'rejected'
  const stageKey = stopped ? (row.rejectedStage ?? row.stage) : row.stage
  const index = stageIndex(stages, stageKey)
  const state: ReferralState = !row.applicationId
    ? 'invited'
    : row.status === 'hired'
      ? 'hired'
      : row.status === 'withdrawn'
        ? 'withdrawn'
        : stopped
          ? 'stopped'
          : 'active'
  return {
    id: row.id,
    name: row.candidateName,
    openingId: row.openingId,
    openingTitle: row.openingTitle,
    teamName: row.teamName,
    invitedAt: row.invitedAt,
    linkSentAt: row.linkSentAt,
    state,
    stage: index >= 0 ? (stages[index] as Stage).name : null,
    step: state === 'hired' ? stages.length : Math.max(index + 1, 0),
    steps: stages.length,
    at: stopped ? row.rejectedAt : state === 'invited' ? null : row.changedAt,
    feedbackSent: row.feedbackStatus === 'sent',
  }
}

export class ReferralService {
  private readonly listeners: ReferralNewsListener[] = []

  constructor(
    private readonly deps: {
      referrals: ReferralStore
      store: RecruitingStore
      core: Pick<CoreStore, 'getPerson'>
      messenger: CandidateMessenger
      leaderStillLeads: (opening: Opening) => Promise<boolean>
      baseUrl: string
      now: () => Date
    },
  ) {}

  onNews(listener: ReferralNewsListener): void {
    this.listeners.push(listener)
  }

  async refer(
    viewer: Viewer,
    input: {
      openingId: string
      name: string
      email: string
      linkedinUrl: string | null
      note: string | null
    },
  ): Promise<ReferralView> {
    const opening = await this.deps.store.getOpening(input.openingId)
    if (!referable(opening)) throw new RecruitingError('not_found', 'opening not found')
    const referrer = await this.deps.core.getPerson(viewer.personId)
    if (!referrer) throw new RecruitingError('forbidden', 'only people of the company refer')
    if (referrer.workEmail.trim().toLowerCase() === input.email.trim().toLowerCase()) {
      throw new RecruitingError('invalid_input', 'a person does not refer themselves')
    }
    const candidateId = await this.deps.store.ensureCandidate({
      name: input.name,
      email: input.email,
      phone: null,
      city: null,
    })
    const created = await this.deps.referrals.create({
      openingId: opening.id,
      referrerId: viewer.personId,
      candidateId,
      linkedinUrl: input.linkedinUrl,
      note: input.note,
    })
    if (!created) throw new RecruitingError('duplicate', 'this person was already referred to this opening')
    await this.sendLink(created.referral.id, created.token, {
      to: input.email,
      name: input.name,
      referrer: referrer.preferredName ?? referrer.name,
      opening,
      senderId: viewer.personId,
    })
    const row = await this.deps.referrals.get(created.referral.id)
    if (!row) throw new RecruitingError('not_found', 'referral not found')
    return viewOf(row, opening)
  }

  async resend(viewer: Viewer, id: string): Promise<ReferralView> {
    const row = await this.deps.referrals.get(id)
    if (row?.referrerId !== viewer.personId) throw new RecruitingError('not_found', 'referral not found')
    if (row.applicationId) throw new RecruitingError('invalid_state', 'the person already applied')
    const opening = await this.deps.store.getOpening(row.openingId)
    if (!referable(opening)) throw new RecruitingError('invalid_state', 'the opening is not open')
    const to = await this.deps.store.readCandidateEmail(
      { personId: viewer.personId, purpose: 'referral_link' },
      row.candidateId,
    )
    if (!to) throw new RecruitingError('invalid_state', 'the referral has no e-mail')
    const referrer = await this.deps.core.getPerson(viewer.personId)
    const token = await this.deps.referrals.renewToken(id)
    await this.sendLink(id, token, {
      to,
      name: row.candidateName,
      referrer: referrer?.preferredName ?? referrer?.name ?? '',
      opening,
      senderId: viewer.personId,
    })
    const fresh = await this.deps.referrals.get(id)
    return viewOf(fresh ?? row, opening)
  }

  private async sendLink(
    id: string,
    token: string,
    input: { to: string; name: string; referrer: string; opening: Opening; senderId: string },
  ): Promise<void> {
    const url = `${this.deps.baseUrl}/careers/${input.opening.slug}?ref=${token}`
    await this.deps.messenger.send({
      channel: 'email',
      to: input.to,
      subject: referralEmail.subject(input.referrer, input.opening.title),
      body: referralEmail.body(input.name, input.referrer, input.opening.title, url),
      senderId: input.senderId,
    })
    await this.deps.referrals.markLinkSent(id, this.deps.now())
  }

  async mine(viewer: Viewer) {
    const rows = await this.deps.referrals.ofReferrer(viewer.personId)
    const openings = await this.openingsOf(rows.map((row) => row.openingId))
    const open = (await this.deps.store.listOpenings({ status: 'open' })).filter(referable)
    return {
      referrals: rows.map((row) => viewOf(row, openings.get(row.openingId))),
      openings: open.map((opening) => ({ id: opening.id, title: opening.title, teamName: opening.teamName })),
    }
  }

  async ofApplication(
    viewer: Viewer,
    applicationId: string,
  ): Promise<{ referrerName: string; note: string | null; linkedinUrl: string | null } | null> {
    const application = await this.deps.store.getApplication(applicationId)
    if (!application) throw new RecruitingError('not_found', 'application not found')
    const opening = await this.deps.store.getOpening(application.openingId)
    if (!opening) throw new RecruitingError('not_found', 'application not found')
    const leads = opening.hiringManagerId === viewer.personId && (await this.deps.leaderStillLeads(opening))
    if (!isPeopleTeam(viewer) && !leads) {
      throw new RecruitingError('not_found', 'application not found')
    }
    const referral = await this.deps.referrals.ofApplication(applicationId)
    if (!referral) return null
    const read = await this.deps.referrals.readNote(
      { personId: viewer.personId, purpose: 'referral_review' },
      referral.id,
    )
    return { referrerName: referral.referrerName, ...read }
  }

  async invitation(token: string, slug: string): Promise<{ referrerName: string } | null> {
    const referral = await this.deps.referrals.byToken(token)
    if (!referral || referral.applicationId) return null
    const opening = await this.deps.store.getOpening(referral.openingId)
    if (!referable(opening) || opening.slug !== slug) return null
    return { referrerName: referral.referrerName }
  }

  async resolve(token: string, openingId: string): Promise<{ id: string; referrerName: string } | null> {
    const referral = await this.deps.referrals.byToken(token)
    if (!referral || referral.applicationId || referral.openingId !== openingId) return null
    return { id: referral.id, referrerName: referral.referrerName }
  }

  async link(referralId: string, applicationId: string, stage: string): Promise<void> {
    await this.deps.referrals.link(referralId, applicationId, `stage:${stage}`)
  }

  async sweep(): Promise<number> {
    const rows = await this.deps.referrals.linked()
    const openings = await this.openingsOf(rows.map((row) => row.openingId))
    const now = this.deps.now()
    let told = 0
    for (const row of rows) {
      const state = stateOf(row)
      if (state === row.toldState) continue
      const view = viewOf(row, openings.get(row.openingId))
      if (
        view.state === 'stopped' &&
        !view.feedbackSent &&
        now.getTime() - Date.parse(row.rejectedAt ?? row.changedAt ?? now.toISOString()) < STOP_WAIT_MS
      ) {
        continue
      }
      const news = newsOf(row, view)
      if (news) {
        for (const listener of this.listeners) {
          await listener(news).catch(() => false)
        }
        told++
      }
      await this.deps.referrals.told(row.id, state, now)
    }
    return told
  }

  async funnel(viewer: Viewer): Promise<ReferralFunnel[]> {
    if (!isPeopleTeam(viewer)) throw new RecruitingError('forbidden', 'only the people team sees this')
    const rows = await this.deps.referrals.funnel()
    const openings = await this.openingsOf(rows.map((row) => row.openingId))
    const byOpening = new Map<string, ReferralFunnel>()
    for (const row of rows) {
      const opening = openings.get(row.openingId)
      if (!opening) continue
      const entry = byOpening.get(row.openingId) ?? {
        openingId: opening.id,
        title: opening.title,
        teamName: opening.teamName,
        referrals: 0,
        applied: 0,
        passedScreening: 0,
        reachedInterview: 0,
        hired: 0,
      }
      entry.referrals++
      if (row.status) {
        entry.applied++
        const hired = row.status === 'hired'
        const index = hired ? opening.stages.length : stageIndex(opening.stages, row.stage)
        const interview = firstInterview(opening.stages)
        if (index > 0) entry.passedScreening++
        if (interview >= 0 && index >= interview) entry.reachedInterview++
        if (hired) entry.hired++
      }
      byOpening.set(row.openingId, entry)
    }
    return [...byOpening.values()].sort((a, b) => b.referrals - a.referrals || a.title.localeCompare(b.title))
  }

  private async openingsOf(ids: string[]): Promise<Map<string, Opening>> {
    const unique = [...new Set(ids)]
    const found = await Promise.all(unique.map((id) => this.deps.store.getOpening(id)))
    return new Map(
      found.filter((opening): opening is Opening => !!opening).map((opening) => [opening.id, opening]),
    )
  }
}

function newsOf(row: ReferralRow, view: ReferralView): ReferralNews | null {
  const base = {
    referrerId: row.referrerId,
    candidateName: row.candidateName,
    openingTitle: row.openingTitle,
  }
  if (view.state === 'hired') return { kind: 'hired', ...base }
  if (view.state === 'stopped' && view.stage) {
    return {
      kind: 'stopped',
      ...base,
      stage: view.stage,
      at: view.at ?? row.invitedAt,
      feedbackSent: view.feedbackSent,
    }
  }
  if (view.state === 'active' && view.stage) return { kind: 'moved', ...base, stage: view.stage }
  return null
}

export const referralEmail = {
  subject: (referrer: string, title: string) => `${referrer} indicou você para a vaga de ${title}`,
  body: (name: string, referrer: string, title: string, url: string) =>
    [
      `Olá, ${name.split(' ')[0]}!`,
      '',
      `${referrer} indicou você para a vaga de ${title}. Se a vaga fizer sentido para você, candidate-se por este link:`,
      url,
      '',
      `${referrer} vai saber em que etapa você está. Suas respostas, a prova e as entrevistas ficam só com o time de Gente e a liderança da vaga.`,
    ].join('\n'),
}
