import {
  Cards,
  ChatsCircle,
  Ear,
  EnvelopeSimple,
  type Icon,
  ListChecks,
  MagnifyingGlass,
  Password,
  Path,
  Student,
  Trophy,
} from '@phosphor-icons/react'
import type { LessonKind } from './api.js'

const kindIcons: Record<LessonKind, Icon> = {
  judge: Cards,
  point: MagnifyingGlass,
  conversation: ChatsCircle,
  choose: ListChecks,
  challenge: Trophy,
}

const unitIcons: Record<string, Icon> = {
  'chats-circle': ChatsCircle,
  ear: Ear,
  'envelope-simple': EnvelopeSimple,
  password: Password,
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
