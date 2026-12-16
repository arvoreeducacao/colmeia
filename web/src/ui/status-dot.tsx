export type Status = 'agent' | 'person' | 'ok' | 'warn' | 'risk' | 'idle' | 'muted'

export function StatusDot({ status, label }: { status: Status; label?: string }) {
  if (!label) return <span className={`e-dot ${status}`} aria-hidden="true" />
  return <span className={`e-dot ${status}`} role="img" aria-label={label} title={label} />
}
