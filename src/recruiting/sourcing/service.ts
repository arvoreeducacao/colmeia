import { createHmac, timingSafeEqual } from 'node:crypto'
import { runAgentStep } from '../../agents/actions.js'
import type { Viewer } from '../../core/types.js'
import { isPeopleTeam } from '../../flows/policy.js'
import { currentTheme } from '../../theme/index.js'
import {
  AGENT,
  agentReader,
  firstName,
  logFailure,
  type RecruitingContext,
  RecruitingError,
} from '../context.js'
import { ChannelUnavailableError } from '../ports.js'
import type { Opening, OpeningDraft } from '../types.js'
import {
  confirmedSession,
  type LinkedInAccountStore,
  type LinkedInClient,
  type LinkedInEvent,
  type LinkedInHit,
  LinkedInLimitError,
  LinkedInNotConnectedError,
  type LinkedInSession,
  LinkedInSessionError,
  linkedInProfile,
} from './linkedin.js'
import type { ProfileLock } from './profile-lock.js'
import {
  linkedInKeywords,
  linkedInPickPrompt,
  linkedInPickSystem,
  outreachPrompt,
  outreachSystem,
  replyPrompt,
  replySystem,
  searchPrompt,
  searchSystem,
} from './prompts.js'
import type { ProspectStore } from './store.js'
import {
  type FoundPerson,
  linkedInPickSchema,
  type ManualProspect,
  outreachOutputSchema,
  type Prospect,
  replyOutputSchema,
  searchOutputSchema,
} from './types.js'

const DAY = 24 * 60 * 60 * 1000

function sameText(value: string): string {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim()
}

export type ThreadReader = {
  thread(
    externalId: string,
  ): Promise<{ mailbox: string; messages: { id: string; from: string; text: string }[] }>
}

export type SourcingConfig = {
  baseUrl: string
  secret: string
  dailyLimit?: number
  searchLimit?: number
  webSearches?: number
  remindAfterDays?: number
  keepDays?: number
  searchOnOpen?: boolean
  onlyProfiles?: ProfileLock | null
  linkedIn?: { client: LinkedInClient; accounts: LinkedInAccountStore } | null
}

type Outreach = { subject: string; opening: string; note?: string }

const NOTE_LIMIT = 300
const RETRY_MESSAGE_MS = 6 * 60 * 60 * 1000

const OPT_OUT_WORDS = /^\s*(sair|parar|pare|remover|descadastrar|unsubscribe|stop)\b/i

const isLinkedIn = (url: string | null) => {
  if (!url) return false
  try {
    return /(^|\.)linkedin\.com$/i.test(new URL(url).hostname)
  } catch {
    return false
  }
}

export class SourcingService {
  private readonly dailyLimit: number
  private readonly searchLimit: number
  private readonly baseUrl: string

  constructor(
    private readonly ctx: RecruitingContext,
    private readonly prospects: ProspectStore,
    private readonly config: SourcingConfig,
    private readonly mail?: ThreadReader,
  ) {
    this.dailyLimit = config.dailyLimit ?? 15
    this.searchLimit = config.searchLimit ?? 10
    this.baseUrl = config.baseUrl.replace(/\/$/, '')
  }

  private async requireOpenOpening(
    viewer: Viewer,
    openingId: string,
  ): Promise<Opening & { draft: OpeningDraft }> {
    const opening = await this.ctx.requireOpening(viewer, openingId)
    if (opening.status !== 'open' || !opening.draft) {
      throw new RecruitingError('invalid_state', 'the opening is not open')
    }
    return opening as Opening & { draft: OpeningDraft }
  }

  private requireLeadOrPeople(viewer: Viewer, opening: Opening): void {
    if (!isPeopleTeam(viewer) && viewer.personId !== opening.hiringManagerId) {
      throw new RecruitingError('forbidden', 'only the people team and the leader of the opening search')
    }
  }

  applyUrl(opening: Opening): string {
    return `${this.baseUrl}/careers/${encodeURIComponent(opening.slug ?? '')}`
  }

  optOutToken(prospectId: string): string {
    const signature = createHmac('sha256', this.config.secret)
      .update(`recruiting-opt-out:${prospectId}`)
      .digest('base64url')
      .slice(0, 32)
    return `${prospectId}.${signature}`
  }

  optOutUrl(prospectId: string): string {
    return `${this.baseUrl}/public/recruiting/opt-out/${this.optOutToken(prospectId)}`
  }

  private prospectOf(token: string): string | undefined {
    const [id, signature] = token.split('.')
    if (!id || !signature) return undefined
    const expected = this.optOutToken(id).split('.')[1] as string
    const given = Buffer.from(signature)
    const wanted = Buffer.from(expected)
    return given.length === wanted.length && timingSafeEqual(given, wanted) ? id : undefined
  }

  async search(viewer: Viewer, openingId: string): Promise<Prospect[]> {
    const opening = await this.requireOpenOpening(viewer, openingId)
    this.requireLeadOrPeople(viewer, opening)
    return this.searchAndContact(opening)
  }

  get searchesOnOpen(): boolean {
    return this.config.searchOnOpen !== false
  }

  async startFor(opening: Opening): Promise<Prospect[]> {
    if (opening.status !== 'open' || !opening.draft) return []
    return this.searchAndContact(opening as Opening & { draft: OpeningDraft })
  }

  private async searchAndContact(opening: Opening & { draft: OpeningDraft }): Promise<Prospect[]> {
    const found = await this.searchFor(opening)
    if ((await this.contactOnItsOwn(opening)) > 0 && this.withinHours()) {
      await this.send(opening).catch(logFailure('sourcing send', opening.id))
    }
    return found
  }

  get locked(): boolean {
    return !!this.config.onlyProfiles
  }

  private allowed(profileUrl: string | null): boolean {
    return !this.config.onlyProfiles || this.config.onlyProfiles.allows(profileUrl)
  }

  private async searchLocked(
    opening: Opening & { draft: OpeningDraft },
    lock: ProfileLock,
  ): Promise<Prospect[]> {
    const client = this.config.linkedIn?.client
    let sender = await this.linkedInSender(opening)
    const known = await this.prospects.known(
      opening.id,
      lock.profiles.map((profile) => profile.profileUrl),
      [],
    )
    const created: Prospect[] = []
    for (const { name, profileUrl } of lock.profiles) {
      if (known.has(profileUrl)) continue
      let hit: LinkedInHit | undefined
      if (client && sender) {
        try {
          const hits = await client.searchPeople({ account: sender.account, keywords: name, limit: 25 })
          hit = hits.find((item) => item.profileUrl.toLowerCase() === profileUrl.toLowerCase())
        } catch (error) {
          logFailure('sourcing locked search', opening.id)(error)
          sender = null
        }
      }
      const prospect = await this.add(
        opening,
        {
          name: hit?.name ?? name,
          city: hit?.location ?? null,
          headline: hit?.headline ?? 'Perfil no LinkedIn',
          profileUrl,
          foundWhere: 'LinkedIn',
          why: hit?.headline ? `No LinkedIn: ${hit.headline}` : 'Perfil no LinkedIn',
          publicEmail: null,
        },
        'linkedin_search',
        null,
      )
      if (prospect) created.push(prospect)
    }
    return created
  }

  private async searchFor(opening: Opening & { draft: OpeningDraft }): Promise<Prospect[]> {
    if (this.config.onlyProfiles) return this.searchLocked(opening, this.config.onlyProfiles)
    const fromLinkedIn = await this.searchLinkedIn(opening).catch((error) => {
      logFailure('sourcing linkedin search', opening.id)(error)
      return [] as Prospect[]
    })
    const room = this.searchLimit - fromLinkedIn.length
    if (room <= 0) return fromLinkedIn
    return [...fromLinkedIn, ...(await this.searchWeb(opening, room))]
  }

  private async searchLinkedIn(opening: Opening & { draft: OpeningDraft }): Promise<Prospect[]> {
    const linkedIn = this.config.linkedIn
    const sender = await this.linkedInSender(opening)
    if (!linkedIn || !sender) return []
    const draft = opening.draft
    const location = draft.workplace.mode === 'remote' ? undefined : (draft.workplace.city ?? undefined)
    const known = new Set(
      (await this.prospects.list({ openingId: opening.id })).flatMap((prospect) =>
        prospect.profileUrl ? [prospect.profileUrl] : [],
      ),
    )
    const hits = (
      await linkedIn.client.searchPeople({
        account: sender.account,
        keywords: linkedInKeywords(draft),
        location,
        limit: 25,
      })
    ).filter((hit) => !known.has(hit.profileUrl))
    if (hits.length === 0) return []
    const { gateway, actions } = this.ctx.deps
    const picked = await runAgentStep(gateway, actions, {
      agent: AGENT,
      action: 'source_linkedin',
      subjectRef: `opening:${opening.id}`,
      recordedInput: { openingId: opening.id, results: hits.length },
      recordedOutput: (result) => ({ picked: result.people.length }),
      call: {
        feature: 'recruiting.sourcing_linkedin',
        system: linkedInPickSystem(),
        prompt: linkedInPickPrompt({ draft, hits, limit: this.searchLimit }),
        schema: linkedInPickSchema,
        effort: 'low',
      },
    })
    const created: Prospect[] = []
    for (const choice of picked.people.slice(0, this.searchLimit)) {
      const hit = hits[choice.index]
      if (!hit) continue
      const person: FoundPerson = {
        name: hit.name,
        city: hit.location,
        headline: hit.headline ?? 'LinkedIn',
        profileUrl: hit.profileUrl,
        foundWhere: 'LinkedIn',
        why: choice.why,
        publicEmail: null,
      }
      const prospect = await this.add(opening, person, 'linkedin_search', null).catch((error) => {
        logFailure('sourcing add', opening.id)(error)
        return undefined
      })
      if (prospect) created.push(prospect)
    }
    return created
  }

  private async searchWeb(opening: Opening & { draft: OpeningDraft }, limit: number): Promise<Prospect[]> {
    const known = await this.prospects.list({ openingId: opening.id })
    const skip = known.flatMap((prospect) => (prospect.profileUrl ? [prospect.profileUrl] : []))
    const { gateway, actions } = this.ctx.deps
    const output = await runAgentStep(gateway, actions, {
      agent: AGENT,
      action: 'source',
      subjectRef: `opening:${opening.id}`,
      recordedInput: { openingId: opening.id, skipped: skip.length },
      recordedOutput: (result) => ({ found: result.people.length }),
      call: {
        feature: 'recruiting.sourcing_search',
        system: searchSystem(),
        prompt: searchPrompt({ draft: opening.draft, skip, limit }),
        schema: searchOutputSchema,
        effort: 'medium',
        maxTokens: 12000,
        webSearches: this.config.webSearches ?? 8,
      },
    })
    const created: Prospect[] = []
    for (const person of output.people.slice(0, limit)) {
      const prospect = await this.add(opening, person, 'web_search', null).catch((error) => {
        logFailure('sourcing add', opening.id)(error)
        return undefined
      })
      if (prospect) created.push(prospect)
    }
    return created
  }

  async addManual(viewer: Viewer, openingId: string, input: ManualProspect): Promise<Prospect> {
    const opening = await this.requireOpenOpening(viewer, openingId)
    this.requireLeadOrPeople(viewer, opening)
    if (!this.allowed(input.profileUrl))
      throw new RecruitingError('invalid_state', 'the search is locked to the profiles of the test')
    const prospect = await this.add(
      opening,
      {
        name: input.name,
        city: input.city,
        headline: input.headline ?? input.foundWhere,
        profileUrl: input.profileUrl ?? `${this.baseUrl}/openings/${opening.id}`,
        foundWhere: input.foundWhere,
        why: input.why,
        publicEmail: input.email,
      },
      'manual',
      viewer.personId,
      input.profileUrl,
    )
    if (!prospect)
      throw new RecruitingError('duplicate', 'this person was already found or asked not to be contacted')
    return prospect
  }

  async addPastCandidate(
    opening: Opening,
    past: {
      name: string
      city: string | null
      email: string
      openingTitle: string
      stage: string
      why: string
    },
    addedBy: string | null,
  ): Promise<Prospect | undefined> {
    if (opening.status !== 'open' || !opening.draft) {
      throw new RecruitingError('invalid_state', 'the opening is not open')
    }
    return this.add(
      opening as Opening & { draft: OpeningDraft },
      {
        name: past.name,
        city: past.city,
        headline: `Candidatura para ${past.openingTitle}, foi até a etapa ${past.stage}`,
        profileUrl: '',
        foundWhere: `sua candidatura para ${past.openingTitle}`,
        why: past.why,
        publicEmail: past.email,
      },
      'past_candidate',
      addedBy,
      null,
    )
  }

  private async add(
    opening: Opening & { draft: OpeningDraft },
    person: FoundPerson,
    foundVia: Prospect['foundVia'],
    addedBy: string | null,
    profileUrl: string | null = person.profileUrl,
  ): Promise<Prospect | undefined> {
    if (!this.allowed(profileUrl)) return undefined
    const email = isLinkedIn(profileUrl) && foundVia !== 'manual' ? null : person.publicEmail
    const index = email ? this.prospects.emailIndex(email) : null
    if (index) {
      if ((await this.prospects.blockedAmong([index])).size > 0) return undefined
      if (foundVia !== 'manual' && foundVia !== 'past_candidate' && (await this.prospects.isCandidate(index)))
        return undefined
    }
    const known = await this.prospects.known(opening.id, profileUrl ? [profileUrl] : [], index ? [index] : [])
    if (known.size > 0) return undefined
    const outreach = await this.draft(
      opening,
      person,
      email ? 'email' : 'linkedin',
      foundVia === 'past_candidate',
    )
    return this.prospects.create({
      openingId: opening.id,
      name: person.name,
      city: person.city,
      headline: person.headline,
      profileUrl,
      foundVia,
      foundWhere: person.foundWhere,
      why: person.why,
      email,
      outreach: JSON.stringify(outreach),
      addedBy,
    })
  }

  private async draft(
    opening: Opening & { draft: OpeningDraft },
    person: FoundPerson,
    reach: 'email' | 'linkedin',
    past = false,
  ): Promise<Outreach> {
    const { gateway, actions } = this.ctx.deps
    return runAgentStep(gateway, actions, {
      agent: AGENT,
      action: 'outreach_draft',
      subjectRef: `opening:${opening.id}`,
      recordedInput: { openingId: opening.id },
      recordedOutput: () => ({ drafted: true }),
      call: {
        feature: 'recruiting.sourcing_outreach',
        system: outreachSystem(),
        prompt: outreachPrompt({
          draft: opening.draft,
          company: (await currentTheme()).name,
          sender: await this.ctx.nameOf(opening.requestedBy),
          person,
          reach,
          past,
        }),
        schema: outreachOutputSchema,
        effort: 'low',
      },
    })
  }

  footer(prospect: Prospect): string {
    if (prospect.foundVia === 'past_candidate')
      return `Guardamos seu contato desde ${prospect.foundWhere}. Para não receber mais mensagens nossas sobre vagas, abra ${this.optOutUrl(prospect.id)} ou responda "sair".`
    return `Achei seu contato em ${prospect.foundWhere}. Para não receber mais mensagens nossas sobre vagas, abra ${this.optOutUrl(prospect.id)} ou responda "sair".`
  }

  async compose(
    opening: Opening,
    prospect: Prospect,
    outreach: Outreach,
  ): Promise<{ subject: string; body: string; manual: string; followUp: string }> {
    const sender = firstName(await this.ctx.nameOf(opening.requestedBy))
    const followUp = [
      outreach.opening.trim(),
      `Se fizer sentido, a inscrição leva uns 15 minutos: ${this.applyUrl(opening)}`,
      sender,
    ]
    const hook = !prospect.hasEmail && outreach.note?.trim() ? [outreach.note.trim()] : []
    return {
      subject: outreach.subject,
      followUp: followUp.join('\n\n'),
      manual: [...hook, ...followUp].join('\n\n'),
      body: [
        outreach.opening.trim(),
        `Se fizer sentido, a inscrição leva uns 15 minutos: ${this.applyUrl(opening)}\nSe não for o momento, tudo bem, é só ignorar este e-mail.`,
        sender,
        this.footer(prospect),
      ].join('\n\n'),
    }
  }

  async previews(prospects: Prospect[], reader = agentReader('outreach_preview')) {
    const texts = await this.prospects.readOutreach(
      reader,
      prospects.map((prospect) => prospect.id),
    )
    const result = new Map<string, Outreach>()
    for (const [id, text] of texts) result.set(id, JSON.parse(text) as Outreach)
    return result
  }

  async approve(viewer: Viewer, openingId: string, prospectIds?: string[]): Promise<number> {
    this.ctx.requirePeopleTeam(viewer)
    const opening = await this.requireOpenOpening(viewer, openingId)
    const found = await this.prospects.list({ openingId: opening.id, statuses: ['found'] })
    const chosen = found.filter(
      (prospect) => this.allowed(prospect.profileUrl) && (!prospectIds || prospectIds.includes(prospect.id)),
    )
    if (chosen.length === 0) throw new RecruitingError('invalid_state', 'no person is waiting for approval')
    const approved = await this.release(opening, chosen, viewer.personId)
    await this.send(opening)
    return approved
  }

  async contactOnItsOwn(opening: Opening): Promise<number> {
    if (opening.status !== 'open' || (await this.ctx.approvalOf(opening)).outreach) return 0
    const found = (await this.prospects.list({ openingId: opening.id, statuses: ['found'] })).filter(
      (prospect) => prospect.foundVia !== 'past_candidate' && this.allowed(prospect.profileUrl),
    )
    if (found.length === 0) return 0
    return this.release(opening, found, null)
  }

  private async release(opening: Opening, chosen: Prospect[], approvedBy: string | null): Promise<number> {
    const sender = await this.linkedInSender(opening)
    let approved = 0
    for (const prospect of chosen) {
      const channel = prospect.hasEmail
        ? 'email'
        : sender && prospect.profileUrl && linkedInProfile(prospect.profileUrl)
          ? 'linkedin'
          : null
      if (!channel) continue
      await this.prospects.update(prospect.id, {
        status: 'approved',
        approvedBy,
        channel,
        senderId: channel === 'linkedin' ? opening.hiringManagerId : opening.requestedBy,
      })
      approved++
    }
    return approved
  }

  async linkedInSender(opening: Opening): Promise<{ personId: string; account: string } | null> {
    const linkedIn = this.config.linkedIn
    if (!linkedIn) return null
    const account = await linkedIn.accounts.get(opening.hiringManagerId)
    return account?.status === 'active' && account.account
      ? { personId: account.personId, account: account.account }
      : null
  }

  async room(opening: Opening): Promise<{ email: number; linkedIn: number | null }> {
    const email = Math.max(
      0,
      this.dailyLimit - (await this.prospects.contactedSince(opening.id, this.startOfDay())),
    )
    const sender = await this.linkedInSender(opening)
    const client = this.config.linkedIn?.client
    if (!sender || !client) return { email, linkedIn: null }
    const linkedIn = await client.inviteRoom(sender.account).catch(() => null)
    return { email, linkedIn }
  }

  canReachByLinkedIn(prospect: Prospect, sender: { account: string } | null): boolean {
    return (
      !prospect.hasEmail &&
      sender !== null &&
      !!prospect.profileUrl &&
      linkedInProfile(prospect.profileUrl) !== null
    )
  }

  async linkedInStatus(viewer: Viewer) {
    const linkedIn = this.config.linkedIn
    if (!linkedIn) return { available: false, status: null, connectedAt: null, session: null }
    const account = await linkedIn.accounts.get(viewer.personId)
    const released = account?.status === 'disconnected' && !account.connectedAt
    const unchecked: LinkedInSession = {
      state: 'unknown',
      lastOkAt: null,
      lastFailedAt: null,
      failingSince: null,
      profile: null,
    }
    const session =
      account?.status !== 'active'
        ? null
        : account.account
          ? confirmedSession(
              await linkedIn.client.sessionStatus(account.account).catch(() => unchecked),
              this.ctx.now(),
            )
          : unchecked
    return {
      available: true,
      status: released ? null : (account?.status ?? null),
      connectedAt: account?.connectedAt ?? null,
      session,
    }
  }

  async connectLinkedIn(viewer: Viewer): Promise<{ url: string; expiresAt: string | null }> {
    const linkedIn = this.config.linkedIn
    if (!linkedIn) throw new RecruitingError('invalid_state', 'the linkedin service is not configured')
    const person = await this.ctx.deps.core.getPerson(viewer.personId)
    if (!person?.workEmail) throw new RecruitingError('invalid_state', 'this person has no work e-mail')
    const link = await linkedIn.client.loginLink(person.workEmail)
    await linkedIn.accounts.connecting(viewer.personId)
    return link
  }

  async disconnectLinkedIn(viewer: Viewer): Promise<void> {
    const linkedIn = this.config.linkedIn
    if (!linkedIn) throw new RecruitingError('invalid_state', 'the linkedin service is not configured')
    await linkedIn.accounts.release(viewer.personId)
  }

  async onLinkedInEvent(event: LinkedInEvent): Promise<void> {
    const linkedIn = this.config.linkedIn
    if (!linkedIn) return
    if (event.event === 'linkedin_connected') {
      const email = event.ownerEmail?.trim().toLowerCase()
      if (!email) return
      const person = (await this.ctx.deps.core.listPeople()).find(
        (candidate) => candidate.workEmail.toLowerCase() === email,
      )
      if (person) await linkedIn.accounts.activate(person.id, event.account)
      return
    }
    if (!event.ref) return
    const prospect = await this.prospects.get(event.ref).catch(() => undefined)
    if (!prospect || prospect.channel !== 'linkedin' || !prospect.senderId) return
    const owner = await linkedIn.accounts.byAccount(event.account)
    if (owner?.personId !== prospect.senderId) return
    await this.prospects.setReply(prospect.id, event.snippet)
    await this.prospects.update(prospect.id, {
      repliedAt: this.ctx.now().toISOString(),
      status: OPT_OUT_WORDS.test(event.snippet) ? 'declined' : 'interested',
    })
  }

  async discard(viewer: Viewer, prospectId: string): Promise<void> {
    const prospect = await this.prospects.get(prospectId)
    if (!prospect) throw new RecruitingError('not_found', 'person not found')
    const opening = await this.ctx.requireOpening(viewer, prospect.openingId)
    this.requireLeadOrPeople(viewer, opening)
    if (prospect.status !== 'found' && prospect.status !== 'approved') {
      throw new RecruitingError('invalid_state', 'this person was already contacted')
    }
    await this.prospects.update(prospectId, { status: 'discarded' })
    await this.prospects.forget(prospectId)
  }

  async editOutreach(viewer: Viewer, prospectId: string, outreach: Outreach): Promise<Prospect> {
    this.ctx.requirePeopleTeam(viewer)
    const prospect = await this.prospects.get(prospectId)
    if (!prospect) throw new RecruitingError('not_found', 'person not found')
    await this.ctx.requireOpening(viewer, prospect.openingId)
    if (prospect.status !== 'found' && prospect.status !== 'approved') {
      throw new RecruitingError('invalid_state', 'this person was already contacted')
    }
    const previous = (await this.previews([prospect], agentReader('outreach_edit'))).get(prospect.id)
    await this.prospects.setOutreach(
      prospectId,
      JSON.stringify({ subject: outreach.subject, opening: outreach.opening, note: previous?.note }),
    )
    return prospect
  }

  async markContacted(viewer: Viewer, prospectId: string): Promise<Prospect> {
    this.ctx.requirePeopleTeam(viewer)
    const prospect = await this.prospects.get(prospectId)
    if (!prospect) throw new RecruitingError('not_found', 'person not found')
    await this.ctx.requireOpening(viewer, prospect.openingId)
    if (prospect.status !== 'found' && prospect.status !== 'approved') {
      throw new RecruitingError('invalid_state', 'this person was already contacted')
    }
    return this.prospects.update(prospectId, {
      status: 'contacted',
      approvedBy: viewer.personId,
      channel: 'by_hand',
      senderId: viewer.personId,
      contactedAt: this.ctx.now().toISOString(),
    })
  }

  followUpDue(prospects: readonly Prospect[]): Prospect[] {
    const due = this.ctx.now().getTime() - (this.config.remindAfterDays ?? 7) * DAY
    return prospects.filter(
      (prospect) =>
        prospect.status === 'contacted' &&
        !prospect.thread &&
        prospect.channel !== 'linkedin' &&
        !prospect.repliedAt &&
        !prospect.remindedAt &&
        prospect.contactedAt !== null &&
        Date.parse(prospect.contactedAt) <= due,
    )
  }

  async followedUp(viewer: Viewer, openingId: string, close: boolean): Promise<number> {
    this.ctx.requirePeopleTeam(viewer)
    const opening = await this.ctx.requireOpening(viewer, openingId)
    const due = this.followUpDue(
      await this.prospects.list({ openingId: opening.id, statuses: ['contacted'] }),
    )
    if (due.length === 0) throw new RecruitingError('invalid_state', 'nobody is waiting for a follow-up')
    for (const prospect of due) {
      await this.prospects.update(
        prospect.id,
        close ? { status: 'no_reply' } : { remindedAt: this.ctx.now().toISOString() },
      )
    }
    return due.length
  }

  private startOfDay(): Date {
    const offset = this.ctx.hours.utcOffsetMinutes * 60_000
    const local = new Date(this.ctx.now().getTime() + offset)
    return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) - offset)
  }

  private withinHours(): boolean {
    const local = new Date(this.ctx.now().getTime() + this.ctx.hours.utcOffsetMinutes * 60_000)
    const hour = local.getUTCHours()
    const day = local.getUTCDay()
    return day >= 1 && day <= 5 && hour >= this.ctx.hours.startHour && hour < this.ctx.hours.endHour
  }

  async send(opening: Opening): Promise<number> {
    const linkedIn = await this.sendLinkedIn(opening).catch((error) => {
      logFailure('sourcing linkedin send', opening.id)(error)
      return 0
    })
    return linkedIn + (await this.sendEmail(opening))
  }

  inviteNote(text: Outreach): string {
    const note = text.note?.trim() || text.opening.trim()
    if (note.length <= NOTE_LIMIT) return note
    const cut = note.slice(0, NOTE_LIMIT - 1)
    return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), NOTE_LIMIT - 40)).trim()}…`
  }

  private async sendLinkedIn(opening: Opening): Promise<number> {
    const linkedIn = this.config.linkedIn
    if (!linkedIn || opening.status !== 'open') return 0
    const approved = (await this.prospects.list({ openingId: opening.id, statuses: ['approved'] })).filter(
      (prospect) => prospect.channel === 'linkedin' && this.allowed(prospect.profileUrl),
    )
    if (approved.length === 0) return 0
    const sender = await this.linkedInSender(opening)
    if (!sender) return 0
    const outreach = await this.previews(approved, agentReader('outreach'))
    let sent = 0
    for (const prospect of approved) {
      const text = outreach.get(prospect.id)
      const profile = prospect.profileUrl ? linkedInProfile(prospect.profileUrl) : null
      if (!text || !profile) continue
      try {
        await linkedIn.client.sendInvite({
          account: sender.account,
          profile,
          note: this.inviteNote(text),
          idempotencyKey: `colmeia-invite-${prospect.id}`,
          ref: prospect.id,
        })
        await this.prospects.update(prospect.id, {
          status: 'contacted',
          senderId: sender.personId,
          contactedAt: this.ctx.now().toISOString(),
        })
        sent++
      } catch (error) {
        if (error instanceof LinkedInLimitError) break
        if (error instanceof LinkedInSessionError) {
          await linkedIn.accounts.disconnect(sender.personId)
          break
        }
        logFailure('sourcing linkedin invite', prospect.id)(error)
      }
    }
    return sent
  }

  async followLinkedIn(): Promise<number> {
    const linkedIn = this.config.linkedIn
    if (!linkedIn) return 0
    const now = this.ctx.now().getTime()
    const waiting = (await this.prospects.list({ statuses: ['contacted'] })).filter(
      (prospect) =>
        prospect.channel === 'linkedin' &&
        this.allowed(prospect.profileUrl) &&
        !prospect.messagedAt &&
        !prospect.repliedAt &&
        now - Date.parse(prospect.updatedAt) >= RETRY_MESSAGE_MS,
    )
    let messaged = 0
    for (const prospect of waiting) {
      const opening = await this.ctx.deps.store.getOpening(prospect.openingId)
      if (opening?.status !== 'open' || !prospect.senderId) continue
      const account = await linkedIn.accounts.get(prospect.senderId)
      const profile = prospect.profileUrl ? linkedInProfile(prospect.profileUrl) : null
      const text = (await this.previews([prospect], agentReader('outreach'))).get(prospect.id)
      if (account?.status !== 'active' || !account.account || !profile || !text) continue
      try {
        await linkedIn.client.sendMessage({
          account: account.account,
          profile,
          text: (await this.compose(opening, prospect, text)).followUp,
          idempotencyKey: `colmeia-message-${prospect.id}`,
          ref: prospect.id,
        })
        await this.prospects.update(prospect.id, { messagedAt: this.ctx.now().toISOString() })
        messaged++
      } catch (error) {
        if (error instanceof LinkedInNotConnectedError) {
          await this.prospects.touch(prospect.id)
          continue
        }
        if (error instanceof LinkedInLimitError) break
        if (error instanceof LinkedInSessionError) {
          await linkedIn.accounts.disconnect(prospect.senderId)
          continue
        }
        logFailure('sourcing linkedin message', prospect.id)(error)
      }
    }
    return messaged
  }

  private async sendEmail(opening: Opening): Promise<number> {
    const approved = (await this.prospects.list({ openingId: opening.id, statuses: ['approved'] })).filter(
      (prospect) => prospect.hasEmail && prospect.channel !== 'linkedin' && this.allowed(prospect.profileUrl),
    )
    const room = this.dailyLimit - (await this.prospects.contactedSince(opening.id, this.startOfDay()))
    if (approved.length === 0 || room <= 0 || opening.status !== 'open') return 0
    const reader = agentReader('outreach')
    const outreach = await this.previews(approved.slice(0, room), reader)
    let sent = 0
    for (const prospect of approved.slice(0, room)) {
      if (await this.prospects.isBlocked(prospect.id)) {
        await this.prospects.remove([prospect.id])
        continue
      }
      const to = await this.prospects.readEmail(reader, prospect)
      const text = outreach.get(prospect.id)
      if (!to || !text) continue
      const message = await this.compose(opening, prospect, text)
      try {
        const { externalId } = await this.ctx.deps.messenger.send({
          channel: 'email',
          to,
          subject: message.subject,
          body: message.body,
          senderId: opening.requestedBy,
          headers: [
            { name: 'List-Unsubscribe', value: `<${this.optOutUrl(prospect.id)}>` },
            { name: 'List-Unsubscribe-Post', value: 'List-Unsubscribe=One-Click' },
          ],
        })
        await this.prospects.update(prospect.id, {
          status: 'contacted',
          thread: externalId,
          contactedAt: this.ctx.now().toISOString(),
        })
        sent++
      } catch (error) {
        if (error instanceof ChannelUnavailableError) break
        logFailure('sourcing send', prospect.id)(error)
      }
    }
    return sent
  }

  async optOut(token: string): Promise<boolean> {
    const id = this.prospectOf(token)
    if (!id) return false
    const index = await this.prospects.emailIndexOf(id)
    if (index) await this.prospects.block(index)
    await this.prospects.remove([id])
    return true
  }

  async claim(
    openingId: string,
    applicant: { email: string; name: string; city: string | null; linkedinUrl: string | null },
    applicationId: string,
  ): Promise<void> {
    const byEmail = await this.prospects.claim(openingId, applicant.email, applicationId)
    if (byEmail) return this.sourced(applicationId, byEmail, null)
    const reachable = await this.prospects.list({
      openingId,
      statuses: ['approved', 'contacted', 'interested', 'no_reply'],
    })
    const profile = applicant.linkedinUrl ? linkedInProfile(applicant.linkedinUrl) : null
    const sameProfile = profile
      ? reachable.find((prospect) => prospect.profileUrl && linkedInProfile(prospect.profileUrl) === profile)
      : undefined
    if (sameProfile) {
      const claimed = await this.prospects.claimById(sameProfile.id, applicationId)
      if (claimed) return this.sourced(applicationId, claimed, null)
    }
    const name = sameText(applicant.name)
    const city = applicant.city ? sameText(applicant.city) : null
    const maybe = reachable.find(
      (prospect) =>
        city && prospect.city && sameText(prospect.name) === name && sameText(prospect.city) === city,
    )
    if (!maybe) return
    await this.ctx.event(
      applicationId,
      null,
      'maybe_sourced',
      `Pode ser a mesma pessoa que a IA achou em ${maybe.foundWhere}`,
      { prospectId: maybe.id },
    )
  }

  private async sourced(applicationId: string, prospect: Prospect, actorId: string | null): Promise<void> {
    await this.ctx.event(
      applicationId,
      actorId,
      'sourced',
      `Veio da busca ativa da IA: achada em ${prospect.foundWhere}`,
      { prospectId: prospect.id },
    )
  }

  async confirmSame(viewer: Viewer, applicationId: string, prospectId: string, same: boolean): Promise<void> {
    this.ctx.requirePeopleTeam(viewer)
    const prospect = await this.prospects.get(prospectId)
    if (!prospect) throw new RecruitingError('not_found', 'person not found')
    await this.ctx.requireOpening(viewer, prospect.openingId)
    if (!same) {
      await this.ctx.event(applicationId, viewer.personId, 'not_sourced', 'Não é a pessoa que a IA achou', {
        prospectId,
      })
      return
    }
    const claimed = await this.prospects.claimById(prospectId, applicationId)
    if (!claimed) throw new RecruitingError('invalid_state', 'this person is already linked')
    await this.sourced(applicationId, claimed, viewer.personId)
  }

  async readReplies(): Promise<number> {
    if (!this.mail) return 0
    let read = 0
    for (const prospect of await this.prospects.list({ statuses: ['contacted', 'interested'] })) {
      if (!prospect.thread) continue
      read += await this.readThread(prospect).catch((error) => {
        logFailure('sourcing reply', prospect.id)(error)
        return 0
      })
    }
    return read
  }

  private async readThread(prospect: Prospect): Promise<number> {
    const { mailbox, messages } = await (this.mail as ThreadReader).thread(prospect.thread as string)
    const start = prospect.lastInboundId
      ? messages.findIndex((message) => message.id === prospect.lastInboundId) + 1
      : 0
    const fresh = messages.slice(start)
    const inbound = fresh.filter((message) => message.from !== mailbox)
    const last = inbound.at(-1)
    if (!last) return 0
    const answeredByPerson = fresh.slice(fresh.indexOf(last) + 1).some((message) => message.from === mailbox)
    await this.prospects.setReply(prospect.id, last.text)
    await this.prospects.update(prospect.id, {
      lastInboundId: last.id,
      repliedAt: this.ctx.now().toISOString(),
    })
    if (OPT_OUT_WORDS.test(last.text)) {
      await this.optOut(this.optOutToken(prospect.id))
      return 1
    }
    const opening = await this.ctx.deps.store.getOpening(prospect.openingId)
    if (!opening?.draft) return 1
    const reader = agentReader('outreach_reply')
    const outreach = (await this.previews([prospect], reader)).get(prospect.id)
    const { gateway, actions } = this.ctx.deps
    const output = await runAgentStep(gateway, actions, {
      agent: AGENT,
      action: 'outreach_reply',
      subjectRef: `opening:${opening.id}`,
      recordedInput: { prospectId: prospect.id },
      recordedOutput: (result) => ({ intent: result.intent }),
      call: {
        feature: 'recruiting.sourcing_reply',
        system: replySystem(),
        prompt: replyPrompt({
          draft: opening.draft,
          outreach: outreach ? `${outreach.subject}\n\n${outreach.opening}` : '',
          reply: inbound.map((message) => message.text).join('\n\n'),
        }),
        schema: replyOutputSchema,
        effort: 'low',
      },
    })
    if (output.intent === 'opt_out') {
      await this.optOut(this.optOutToken(prospect.id))
      return 1
    }
    const status =
      output.intent === 'not_now'
        ? 'declined'
        : output.intent === 'interested'
          ? 'interested'
          : prospect.status
    await this.prospects.update(prospect.id, { status })
    if (answeredByPerson || opening.status !== 'open' || !this.allowed(prospect.profileUrl)) return 1
    const to = await this.prospects.readEmail(reader, prospect)
    if (!to) return 1
    const link = output.intent === 'not_now' ? '' : `\n\n${this.applyUrl(opening)}`
    await this.ctx.deps.messenger.send({
      channel: 'email',
      to,
      subject: outreach ? `Re: ${outreach.subject}` : `Re: ${opening.title}`,
      body: `${output.answer}${link}\n\n${firstName(await this.ctx.nameOf(opening.requestedBy))}`,
      senderId: opening.requestedBy,
      thread: prospect.thread,
    })
    return 1
  }

  async remind(): Promise<number> {
    const now = this.ctx.now().getTime()
    const wait = (this.config.remindAfterDays ?? 7) * DAY
    let reminded = 0
    for (const prospect of await this.prospects.list({ statuses: ['contacted'] })) {
      if (prospect.repliedAt || !prospect.contactedAt) continue
      if (prospect.channel === 'linkedin') {
        const since = prospect.messagedAt ?? prospect.contactedAt
        const limit = prospect.messagedAt ? wait : 3 * wait
        if (now - Date.parse(since) > limit) await this.prospects.update(prospect.id, { status: 'no_reply' })
        continue
      }
      if (prospect.remindedAt) {
        if (now - Date.parse(prospect.remindedAt) > wait) {
          await this.prospects.update(prospect.id, { status: 'no_reply' })
        }
        continue
      }
      if (now - Date.parse(prospect.contactedAt) <= wait || !prospect.thread) continue
      if (!this.allowed(prospect.profileUrl)) continue
      const opening = await this.ctx.deps.store.getOpening(prospect.openingId)
      if (opening?.status !== 'open') continue
      const to = await this.prospects.readEmail(agentReader('outreach_reminder'), prospect)
      if (!to) continue
      await this.ctx.deps.messenger.send({
        channel: 'email',
        to,
        subject: `Re: ${opening.title}`,
        body: [
          `Oi, ${firstName(prospect.name)}! Só voltando aqui sobre a vaga de ${opening.title}. Se quiser conversar, a inscrição está em ${this.applyUrl(opening)}. Se não for o momento, sem problema: não escrevo de novo.`,
          firstName(await this.ctx.nameOf(opening.requestedBy)),
          this.footer(prospect),
        ].join('\n\n'),
        senderId: opening.requestedBy,
        thread: prospect.thread,
      })
      await this.prospects.update(prospect.id, { remindedAt: this.ctx.now().toISOString() })
      reminded++
    }
    return reminded
  }

  async purge(): Promise<number> {
    const keep = (this.config.keepDays ?? 90) * DAY
    return this.prospects.remove(await this.prospects.stale(new Date(this.ctx.now().getTime() - keep)))
  }

  async tick(): Promise<void> {
    if (this.withinHours()) {
      for (const opening of await this.ctx.deps.store.listOpenings({ status: 'open' })) {
        await this.contactOnItsOwn(opening).catch(logFailure('sourcing release', opening.id))
        await this.send(opening).catch(logFailure('sourcing send', opening.id))
      }
      await this.remind().catch(logFailure('sourcing', 'remind'))
      await this.followLinkedIn().catch(logFailure('sourcing', 'linkedin follow'))
    }
    await this.readReplies().catch(logFailure('sourcing', 'replies'))
    await this.purge().catch(logFailure('sourcing', 'purge'))
  }
}
