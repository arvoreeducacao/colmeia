import {
  Bug,
  ChartBar,
  ChartLineUp,
  Cloud,
  FigmaLogo,
  GithubLogo,
  GoogleLogo,
  Handshake,
  type Icon,
  Key,
  Phone,
  ShieldCheck,
  SlackLogo,
  Sliders,
  Tree,
} from '@phosphor-icons/react'

const icons: Record<string, Icon> = {
  bug: Bug,
  'chart-bar': ChartBar,
  'chart-line-up': ChartLineUp,
  cloud: Cloud,
  'figma-logo': FigmaLogo,
  'github-logo': GithubLogo,
  'google-logo': GoogleLogo,
  handshake: Handshake,
  phone: Phone,
  'shield-check': ShieldCheck,
  'slack-logo': SlackLogo,
  sliders: Sliders,
  tree: Tree,
}

export function SystemIcon({ icon }: { icon: string | null }) {
  const Component = (icon && icons[icon]) || Key
  return <Component aria-hidden="true" className="ac-sys-icon" />
}
