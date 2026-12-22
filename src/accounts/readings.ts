import { type MatchedPerson, type MatchKind, matchAccounts } from './match.js'
import {
  type AccountReader,
  type ExternalAccount,
  ReadingUnavailable,
  type ReadState,
  type ReadSystemId,
  readSystemIds,
  type SystemReading,
} from './types.js'

export const readSystemLabels: Record<ReadSystemId, { name: string; icon: string }> = {
  google: { name: 'Google Workspace', icon: 'google-logo' },
  github: { name: 'GitHub', icon: 'github-logo' },
  aws: { name: 'AWS', icon: 'cloud' },
  slack: { name: 'Slack', icon: 'slack-logo' },
  arvore: { name: 'Plataforma Árvore', icon: 'tree' },
  metabase: { name: 'Metabase', icon: 'chart-bar' },
  posthog: { name: 'PostHog', icon: 'chart-line-up' },
  glitchtip: { name: 'GlitchTip', icon: 'bug' },
  hubspot: { name: 'HubSpot', icon: 'handshake' },
  cloudflare: { name: 'Cloudflare', icon: 'shield-check' },
  crm: { name: 'CRM', icon: 'handshake' },
  polen: { name: 'Pólen', icon: 'flower' },
  propolis: { name: 'Própolis', icon: 'kanban' },
  superautor: { name: 'SuperAutor', icon: 'pencil' },
  dokploy: { name: 'Dokploy', icon: 'rocket' },
  clickhouse: { name: 'ClickHouse', icon: 'database' },
  'cloudflare-zero-trust': { name: 'Cloudflare Zero Trust', icon: 'shield-check' },
  pritunl: { name: 'Pritunl', icon: 'lock' },
  signoz: { name: 'SigNoz', icon: 'pulse' },
  mysql: { name: 'Banco de dados', icon: 'database' },
  onepassword: { name: '1Password', icon: 'key' },
  'app-store-connect': { name: 'App Store Connect', icon: 'app-store' },
  'google-play': { name: 'Google Play Console', icon: 'google-play' },
}

export type StrayKind = 'company' | 'outside' | 'service'

export type Stray = { label: string; name: string | null; kind: StrayKind }

export type ReadSystemView = {
  id: ReadSystemId
  name: string
  icon: string
  state: ReadState
  readAt: string | null
  reason: string | null
  accounts: number
  holders: ReadonlySet<string>
  heldAs: ReadonlyMap<string, HeldAccount[]>
  strays: Stray[]
}

export type UnregisteredAccount = {
  email: string
  name: string | null
  title: string | null
  since: string | null
  guest: boolean
}

export type HeldAccount = { account: string; by: MatchKind }

const labelOf = (account: ExternalAccount) => account.emails[0] ?? account.login ?? account.name ?? account.id

const domainOf = (email: string) => email.toLowerCase().split('@')[1] ?? ''

const strayOf =
  (ownDomains: ReadonlySet<string>) =>
  (account: ExternalAccount): Stray => ({
    label: labelOf(account),
    name: account.name,
    kind: kindOf(account, ownDomains),
  })

const nameWordsOf = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)

const looksLikePerson = (email: string, name: string | null) => {
  const local = nameWordsOf(email.split('@')[0] ?? '')
  const named = name ? nameWordsOf(name) : []
  return local.length >= 2 && named.length >= 2 && named[0] === local[0]
}

function kindOf(account: ExternalAccount, ownDomains: ReadonlySet<string>): StrayKind {
  const own = account.emails.filter((email) => ownDomains.has(domainOf(email)))
  if (own.length > 0) return own.some((email) => looksLikePerson(email, account.name)) ? 'company' : 'service'
  return account.emails.length > 0 ? 'outside' : 'service'
}

export class AccountReadings {
  private readonly readings = new Map<ReadSystemId, SystemReading>()
  private photoIndex: { source: ExternalAccount[]; byEmail: Map<string, string> } | undefined

  constructor(
    private readonly deps: {
      readers: readonly AccountReader[]
      offReason?: (systemId: ReadSystemId, name: string) => string | null
      now?: () => Date
      log?: (message: string, error?: unknown) => void
    },
  ) {}

  private now() {
    return (this.deps.now ?? (() => new Date()))()
  }

  private offReason(systemId: ReadSystemId): string {
    const { name } = readSystemLabels[systemId]
    return this.deps.offReason?.(systemId, name) ?? `A Colmeia não tem a credencial para ler ${name}.`
  }

  get configured(): ReadSystemId[] {
    return this.deps.readers.map((reader) => reader.systemId)
  }

  async refresh(): Promise<void> {
    await Promise.all(
      this.deps.readers.map(async (reader) => {
        const previous = this.readings.get(reader.systemId)
        try {
          const accounts = await reader.read()
          this.readings.set(reader.systemId, {
            systemId: reader.systemId,
            state: 'ok',
            readAt: this.now().toISOString(),
            failedAt: null,
            accounts,
          })
        } catch (error) {
          if (error instanceof ReadingUnavailable) {
            this.readings.set(reader.systemId, {
              systemId: reader.systemId,
              state: 'off',
              readAt: null,
              failedAt: null,
              accounts: null,
              reason: error.reason,
            })
            return
          }
          this.deps.log?.(`account reading of ${reader.systemId} failed`, error)
          this.readings.set(reader.systemId, {
            systemId: reader.systemId,
            state: 'failed',
            readAt: previous?.readAt ?? null,
            failedAt: this.now().toISOString(),
            accounts: previous?.accounts ?? null,
          })
        }
      }),
    )
  }

  photoUrlOf(email: string): string | null {
    const accounts = this.readings.get('google')?.accounts
    if (!accounts) return null
    if (this.photoIndex?.source !== accounts) {
      const byEmail = new Map<string, string>()
      for (const account of accounts) {
        if (!account.active || !account.photoUrl) continue
        for (const address of account.emails) byEmail.set(address.toLowerCase(), account.photoUrl)
      }
      this.photoIndex = { source: accounts, byEmail }
    }
    return this.photoIndex.byEmail.get(email.trim().toLowerCase()) ?? null
  }

  accountsOf(systemId: ReadSystemId, people: readonly MatchedPerson[], personId: string): ExternalAccount[] {
    const accounts = this.readings.get(systemId)?.accounts
    if (!accounts) return []
    return matchAccounts(people, accounts).holders.get(personId) ?? []
  }

  current(): SystemReading[] {
    return readSystemIds.map(
      (systemId) =>
        this.readings.get(systemId) ?? {
          systemId,
          state: 'off',
          readAt: null,
          failedAt: null,
          accounts: null,
          reason: this.configured.includes(systemId) ? null : this.offReason(systemId),
        },
    )
  }

  unregistered(people: readonly MatchedPerson[]): UnregisteredAccount[] {
    const straysOf = (systemId: ReadSystemId) =>
      matchAccounts(people, this.readings.get(systemId)?.accounts ?? []).strays
    const chat = new Map(
      straysOf('slack').flatMap((account) =>
        account.emails.map((email): [string, ExternalAccount] => [email.toLowerCase(), account]),
      ),
    )
    return straysOf('google')
      .flatMap((account): UnregisteredAccount[] => {
        const [email] = account.emails
        const member = account.emails.map((item) => chat.get(item.toLowerCase())).find(Boolean)
        if (!email || !member) return []
        return [
          {
            email: email.toLowerCase(),
            name: account.name ?? member.name,
            title: account.title ?? member.title ?? null,
            since: account.createdAt ?? null,
            guest: member.guest === true,
          },
        ]
      })
      .sort((a, b) => (a.name ?? a.email).localeCompare(b.name ?? b.email, 'pt-BR'))
  }

  view(people: readonly MatchedPerson[]): ReadSystemView[] {
    const ownDomains = new Set(people.map((person) => domainOf(person.workEmail)).filter(Boolean))
    return this.current().map((reading) => {
      const labels = readSystemLabels[reading.systemId]
      const base = {
        id: reading.systemId,
        ...labels,
        state: reading.state,
        readAt: reading.readAt,
        reason: reading.reason ?? null,
      }
      if (!reading.accounts)
        return { ...base, accounts: 0, holders: new Set<string>(), heldAs: new Map(), strays: [] }
      const { holders, strays, how } = matchAccounts(people, reading.accounts)
      return {
        ...base,
        accounts: reading.accounts.filter((account) => account.active).length,
        holders: new Set(holders.keys()),
        heldAs: new Map(
          [...holders].map(([personId, accounts]) => [
            personId,
            accounts.map((account) => ({ account: labelOf(account), by: how.get(account) ?? 'email' })),
          ]),
        ),
        strays: strays.map(strayOf(ownDomains)).sort((a, b) => a.label.localeCompare(b.label, 'pt-BR')),
      }
    })
  }
}
