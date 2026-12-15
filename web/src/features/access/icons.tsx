import {
  ChartBar,
  Cloud,
  FigmaLogo,
  GithubLogo,
  GoogleLogo,
  Handshake,
  type Icon,
  Key,
  Phone,
  SlackLogo,
  Sliders,
} from '@phosphor-icons/react'

const icons: Record<string, Icon> = {
  'chart-bar': ChartBar,
  cloud: Cloud,
  'figma-logo': FigmaLogo,
  'github-logo': GithubLogo,
  'google-logo': GoogleLogo,
  handshake: Handshake,
  phone: Phone,
  'slack-logo': SlackLogo,
  sliders: Sliders,
}

export function SystemIcon({ icon }: { icon: string | null }) {
  const Component = (icon && icons[icon]) || Key
  return <Component aria-hidden="true" className="ac-sys-icon" />
}
