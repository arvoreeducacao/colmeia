import { initials } from '../i18n/format.js'

export function Avatar({ name, size = 'md' }: { name: string; size?: 'sm' | 'md' | 'lg' }) {
  return (
    <span className={`e-ini e-ini-${size}`} aria-hidden="true">
      {initials(name)}
    </span>
  )
}
