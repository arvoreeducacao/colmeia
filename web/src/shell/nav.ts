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
export type NavGroupId =
  'inbox' | 'hire' | 'enter_and_leave' | 'journey' | 'base' | 'my_team' | 'me' | 'footer'

const slotDefinitions = {
  decide: { group: 'inbox', icon: Tray },
  conversations: { group: 'inbox', icon: ChatText },
  indicators: { group: 'inbox', icon: ChartLineUp },
  openings: { group: 'hire', icon: Briefcase },
  assessments: { group: 'hire', icon: Exam },
  employer_brand: { group: 'hire', icon: Megaphone },
  admissions: { group: 'enter_and_leave', icon: DoorOpen },
  offboardings: { group: 'enter_and_leave', icon: SignOut },
  probation: { group: 'journey', icon: HourglassMedium },
  positions: { group: 'journey', icon: TrendUp },
  time_off: { group: 'journey', icon: SunHorizon },
  company_time_clock: { group: 'journey', icon: Clock },
  leadership: { group: 'journey', icon: ChatsCircle },
  performance: { group: 'journey', icon: Target },
  development: { group: 'journey', icon: Plant },
  climate: { group: 'journey', icon: Thermometer },
  listening: { group: 'journey', icon: Ear },
  tracks: { group: 'journey', icon: Path },
  people: { group: 'base', icon: UsersThree },
  org_chart: { group: 'base', icon: Graph },
  office: { group: 'base', icon: MapTrifold },
  access: { group: 'base', icon: Key },
  access_systems: { group: 'base', icon: SquaresFour },
  policies: { group: 'base', icon: Scroll },
  settings: { group: 'footer', icon: GearSix },
  my_team: { group: 'my_team', icon: Users },
  team_leadership: { group: 'my_team', icon: ChatsCircle },
  team_openings: { group: 'my_team', icon: Briefcase },
  team_reviews: { group: 'my_team', icon: Target },
  team_development: { group: 'my_team', icon: Plant },
  team_time_off: { group: 'my_team', icon: SunHorizon },
  team_climate: { group: 'my_team', icon: Thermometer },
  my_journey: { group: 'me', icon: Handshake },
  time_clock: { group: 'me', icon: Clock },
  my_listening: { group: 'me', icon: Ear },
  my_conversations: { group: 'me', icon: ChatsCircle },
  my_feedback: { group: 'me', icon: ChatCircleText },
  my_time_off: { group: 'me', icon: SunHorizon },
  my_requests: { group: 'me', icon: HandCoins },
  my_tracks: { group: 'me', icon: Path },
  my_reviews: { group: 'me', icon: Target },
  my_development: { group: 'me', icon: Plant },
  my_referrals: { group: 'me', icon: UserPlus },
  my_policies: { group: 'me', icon: Scroll },
  my_data: { group: 'me', icon: IdentificationCard },
  my_memory: { group: 'me', icon: Notebook },
  my_slack: { group: 'me', icon: LinkSimple },
  payslips: { group: 'me', icon: Receipt },
} as const satisfies Record<string, { group: NavGroupId; icon: Icon }>

export type NavSlot = keyof typeof slotDefinitions

const slotOrder = Object.keys(slotDefinitions) as NavSlot[]

const groupOrder: Record<NavMode, NavGroupId[]> = {
  people_ops: ['inbox', 'hire', 'enter_and_leave', 'journey', 'base', 'footer'],
  me: ['my_team', 'me'],
}

export function modeOfGroup(group: NavGroupId): NavMode {
  return group === 'me' || group === 'my_team' ? 'me' : 'people_ops'
}

export type NavItem = NavEntry & { label: string; icon: Icon; group: NavGroupId; mode: NavMode }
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
    const { group, icon } = slotDefinitions[slot]
    const mode = modeOfGroup(group)
    if (!modes.includes(mode)) return []
    if (entry.visible && !entry.visible(session)) return []
    return [{ ...entry, label: messages.nav.slots[slot], icon, group, mode }]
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
