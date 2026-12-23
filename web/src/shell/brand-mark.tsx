export function BrandMark() {
  return (
    <svg className="brand-mark" viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      <rect width="64" height="64" rx="15" fill="var(--cera-action)" />
      <path d="M14 49H50V41C50 27 42 15 32 15C22 15 14 27 14 41Z" fill="var(--cera-on-action)" />
      <g stroke="var(--cera-action)" strokeWidth="3">
        <line x1="14" y1="28" x2="50" y2="28" />
        <line x1="12" y1="38.5" x2="52" y2="38.5" />
      </g>
      <path d="M27.5 49V46A4.5 4.5 0 0 1 36.5 46V49Z" fill="var(--cera-action)" />
      <rect
        x="1"
        y="1"
        width="62"
        height="62"
        rx="14"
        fill="none"
        stroke="var(--person-edge)"
        strokeWidth="2"
      />
    </svg>
  )
}
