import {
  Cards,
  ChatCircleDots,
  ChatsCircle,
  Ear,
  EnvelopeSimple,
  type Icon,
  Lightning,
  ListChecks,
  MagnifyingGlass,
  Password,
  Path,
  Siren,
  Student,
  Trophy,
} from '@phosphor-icons/react'
import type { LessonKind } from './api.js'

const kindIcons: Record<LessonKind, Icon> = {
  judge: Cards,
  spot: MagnifyingGlass,
  choice: ListChecks,
  chat: ChatsCircle,
  challenge: Lightning,
  trophy: Trophy,
}

const unitIcons: Record<string, Icon> = {
  'chat-circle-dots': ChatCircleDots,
  'chats-circle': ChatsCircle,
  ear: Ear,
  'envelope-simple': EnvelopeSimple,
  password: Password,
  siren: Siren,
  student: Student,
  trophy: Trophy,
}

export function KindIcon({ kind, className }: { kind: LessonKind; className?: string }) {
  const IconComponent = kindIcons[kind]
  return <IconComponent aria-hidden="true" className={className} />
}

export function UnitIcon({ icon, className }: { icon: string | null; className?: string }) {
  const IconComponent = (icon ? unitIcons[icon] : undefined) ?? Path
  return <IconComponent aria-hidden="true" className={className} />
}
