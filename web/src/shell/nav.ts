import type { Icon } from '@phosphor-icons/react'
import {
  Briefcase,
  ChartLineUp,
  ChatCircleText,
  ChatsCircle,
  ChatText,
  Clock,
  DoorOpen,
  Ear,
  Exam,
  GearSix,
  Graph,
  HandCoins,
  Handshake,
  HourglassMedium,
  IdentificationCard,
  Key,
  LinkSimple,
  MapTrifold,
  Megaphone,
  Notebook,
  Path,
  Plant,
  Receipt,
  Scroll,
  SignOut,
  SquaresFour,
  SunHorizon,
  Target,
  Thermometer,
  Tray,
  TrendUp,
  UserPlus,
  Users,
  UsersThree,
} from '@phosphor-icons/react'
import type { Feature, NavEntry } from '../app/feature.js'
import { hasPeopleOpsAccess, type Session } from '../session/session.js'
import { messages } from './messages.js'

export type NavMode = 'people_ops' | 'me'
export type NavGroupId = 'inbox' | 'journey' | 'base' | 'my_team' | 'me' | 'account' | 'footer'

const bundleIcons = {
  hiring: Briefcase,
  comings_and_goings: DoorOpen,
  time: Clock,
  growth: Plant,
  climate_and_leaders: Thermometer,
  company: UsersThree,
  access_and_systems: Key,
  team_people: Users,
  team_growth: Target,
  my_time: Clock,
  my_talks: ChatCircleText,
  my_growth: Plant,
} as const satisfies Record<string, Icon>

export type NavBundleId = keyof typeof bundleIcons

type SlotDefinition = { group: NavGroupId; icon: Icon; bundle?: NavBundleId }

const slotDefinitions = {
  decide: { group: 'inbox', icon: Tray },
  conversations: { group: 'inbox', icon: ChatText },
  indicators: { group: 'inbox', icon: ChartLineUp },
  openings: { group: 'journey', icon: Briefcase, bundle: 'hiring' },
  assessments: { group: 'journey', icon: Exam, bundle: 'hiring' },
  employer_brand: { group: 'journey', icon: Megaphone, bundle: 'hiring' },
  admissions: { group: 'journey', icon: DoorOpen, bundle: 'comings_and_goings' },
  probation: { group: 'journey', icon: HourglassMedium, bundle: 'comings_and_goings' },
  offboardings: { group: 'journey', icon: SignOut, bundle: 'comings_and_goings' },
  company_time_clock: { group: 'journey', icon: Clock, bundle: 'time' },
  time_off: { group: 'journey', icon: SunHorizon, bundle: 'time' },
  performance: { group: 'journey', icon: Target, bundle: 'growth' },
  development: { group: 'journey', icon: Plant, bundle: 'growth' },
  tracks: { group: 'journey', icon: Path, bundle: 'growth' },
  positions: { group: 'journey', icon: TrendUp, bundle: 'growth' },
  climate: { group: 'journey', icon: Thermometer, bundle: 'climate_and_leaders' },
  leadership: { group: 'journey', icon: ChatsCircle, bundle: 'climate_and_leaders' },
  listening: { group: 'journey', icon: Ear },
  people: { group: 'base', icon: UsersThree, bundle: 'company' },
  org_chart: { group: 'base', icon: Graph, bundle: 'company' },
  office: { group: 'base', icon: MapTrifold, bundle: 'company' },
  access: { group: 'base', icon: Key, bundle: 'access_and_systems' },
  access_systems: { group: 'base', icon: SquaresFour, bundle: 'access_and_systems' },
  policies: { group: 'base', icon: Scroll },
  settings: { group: 'footer', icon: GearSix },
  my_team: { group: 'my_team', icon: Users, bundle: 'team_people' },
  team_time_off: { group: 'my_team', icon: SunHorizon, bundle: 'team_people' },
  team_climate: { group: 'my_team', icon: Thermometer, bundle: 'team_people' },
  team_leadership: { group: 'my_team', icon: ChatsCircle },
  team_reviews: { group: 'my_team', icon: Target, bundle: 'team_growth' },
  team_development: { group: 'my_team', icon: Plant, bundle: 'team_growth' },
  team_openings: { group: 'my_team', icon: Briefcase },
  my_journey: { group: 'me', icon: Handshake },
  time_clock: { group: 'me', icon: Clock, bundle: 'my_time' },
  my_time_off: { group: 'me', icon: SunHorizon, bundle: 'my_time' },
  my_office: { group: 'me', icon: MapTrifold },
  my_conversations: { group: 'me', icon: ChatsCircle, bundle: 'my_talks' },
  my_feedback: { group: 'me', icon: ChatCircleText, bundle: 'my_talks' },
  my_reviews: { group: 'me', icon: Target, bundle: 'my_growth' },
  my_development: { group: 'me', icon: Plant, bundle: 'my_growth' },
  my_tracks: { group: 'me', icon: Path, bundle: 'my_growth' },
  my_requests: { group: 'me', icon: HandCoins },
  payslips: { group: 'me', icon: Receipt },
  my_referrals: { group: 'me', icon: UserPlus },
  my_policies: { group: 'me', icon: Scroll },
  my_listening: { group: 'me', icon: Ear },
  my_data: { group: 'account', icon: IdentificationCard },
  my_memory: { group: 'account', icon: Notebook },
  my_slack: { group: 'account', icon: LinkSimple },
} as const satisfies Record<string, SlotDefinition>

export type NavSlot = keyof typeof slotDefinitions

const slotOrder = Object.keys(slotDefinitions) as NavSlot[]

const groupOrder: Record<NavMode, NavGroupId[]> = {
  people_ops: ['inbox', 'journey', 'base', 'footer'],
  me: ['my_team', 'me', 'account'],
}

export function modeOfGroup(group: NavGroupId): NavMode {
  return group === 'me' || group === 'my_team' || group === 'account' ? 'me' : 'people_ops'
}

export type NavItem = NavEntry & {
  label: string
  icon: Icon
  group: NavGroupId
  mode: NavMode
  bundle?: NavBundleId
}
export type NavGroup = { id: NavGroupId; label: string | null; items: NavItem[] }
export type Nav = Record<NavMode, NavGroup[]>

export function availableModes(session: Session): NavMode[] {
  return hasPeopleOpsAccess(session) ? ['people_ops', 'me'] : ['me']
}

export function buildNav(features: readonly Feature[], session: Session): Nav {
  const modes = availableModes(session)
  const bySlot = new Map<NavSlot, NavEntry>()
  for (const feature of features) {
    for (const entry of feature.nav ?? []) {
      if (bySlot.has(entry.slot)) throw new Error(`nav slot ${entry.slot} is registered twice`)
      bySlot.set(entry.slot, entry)
    }
  }
  const items: NavItem[] = slotOrder.flatMap((slot) => {
    const entry = bySlot.get(slot)
    if (!entry) return []
    const { group, icon, bundle }: SlotDefinition = slotDefinitions[slot]
    const mode = modeOfGroup(group)
    if (!modes.includes(mode)) return []
    if (entry.visible && !entry.visible(session)) return []
    return [{ ...entry, label: messages.nav.slots[slot], icon, group, mode, bundle }]
  })
  const nav: Nav = { people_ops: [], me: [] }
  for (const mode of modes) {
    const groups = groupOrder[mode]
      .map((group) => ({ id: group, items: items.filter((item) => item.group === group) }))
      .filter((group) => group.items.length > 0)
    const withTeam = groups.some((group) => group.id === 'my_team')
    nav[mode] = groups.map((group) => ({
      ...group,
      label: group.id === 'me' && withTeam ? messages.nav.meWithTeam : messages.nav.groups[group.id],
    }))
  }
  return nav
}

export function navItems(nav: Nav, mode?: NavMode): NavItem[] {
  const modes: NavMode[] = mode ? [mode] : ['people_ops', 'me']
  return modes.flatMap((current) => nav[current].flatMap((group) => group.items))
}

export function accountItems(nav: Nav): NavItem[] {
  return nav.me.flatMap((group) => (group.id === 'account' ? group.items : []))
}

export type MenuEntry = { id: string; label: string; icon: Icon; to: string; items: NavItem[] }

export function menuEntries(items: readonly NavItem[]): MenuEntry[] {
  const entries: MenuEntry[] = []
  for (const item of items) {
    const { bundle } = item
    const mates = bundle ? items.filter((other) => other.bundle === bundle) : []
    if (!bundle || mates.length < 2) {
      entries.push({ id: item.slot, label: item.label, icon: item.icon, to: item.to, items: [item] })
    } else if (mates[0] === item) {
      entries.push({
        id: bundle,
        label: messages.nav.bundles[bundle],
        icon: bundleIcons[bundle],
        to: item.to,
        items: mates,
      })
    }
  }
  return entries
}

const tabLabels: Partial<Record<NavSlot, string>> = messages.nav.tabs

export const tabLabel = (item: NavItem): string => tabLabels[item.slot] ?? item.label

export function pageTabs(nav: Nav, pathname: string): MenuEntry | undefined {
  const item = navItems(nav).find((candidate) => candidate.to === pathname)
  if (!item?.bundle) return undefined
  const entry = menuEntries(navItems(nav, item.mode)).find((candidate) => candidate.items.includes(item))
  return entry && entry.items.length > 1 ? entry : undefined
}

export function matchesPath(to: string, pathname: string): boolean {
  if (to === '/') return pathname === '/'
  return pathname === to || pathname.startsWith(`${to}/`)
}

export function activeNavItem(nav: Nav, pathname: string): NavItem | undefined {
  let best: { item: NavItem; length: number } | undefined
  for (const item of navItems(nav)) {
    for (const path of [item.to, ...(item.also ?? [])]) {
      if (matchesPath(path, pathname) && (!best || path.length > best.length))
        best = { item, length: path.length }
    }
  }
  return best?.item
}

export function modeHome(nav: Nav, mode: NavMode): string | undefined {
  return navItems(nav, mode).find((item) => item.group !== 'footer')?.to
}

export function defaultMode(session: Session): NavMode {
  return availableModes(session)[0] ?? 'me'
}

export function homePath(nav: Nav, session: Session): string | undefined {
  const first = defaultMode(session)
  return (
    modeHome(nav, first) ??
    availableModes(session)
      .map((mode) => modeHome(nav, mode))
      .find(Boolean)
  )
}
