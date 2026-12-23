export function BrandMark() {
  return (
    <svg className="brand-mark" viewBox="0 0 100 100" aria-hidden="true" focusable="false">
      <rect width="100" height="100" rx="24" fill="var(--seal-ground)" />
      <g
        transform="translate(13.35 13.35) scale(0.733)"
        fill="none"
        stroke="var(--seal-line)"
        strokeWidth="9"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M33.5 83H22C10 48 26 16 50 16C74 16 90 48 78 83H66.5M26 39C40 43 60 43 74 39M19 60C38 65 62 65 81 60" />
        <circle cx="50" cy="82" r="9.5" fill="var(--seal-dot)" stroke="none" />
      </g>
      <rect
        x="1.5"
        y="1.5"
        width="97"
        height="97"
        rx="22.5"
        fill="none"
        stroke="var(--seal-edge)"
        strokeWidth="3"
      />
    </svg>
  )
}
