export function Bar({ value, max }: { value: number; max: number }) {
  const width = max === 0 || value === 0 ? 0 : Math.max(2, Math.round((value / max) * 100))
  return (
    <span className="in-bar" aria-hidden="true">
      {width > 0 ? <span style={{ width: `${width}%` }} /> : null}
    </span>
  )
}
