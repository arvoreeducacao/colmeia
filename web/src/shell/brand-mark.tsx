const line =
  'M33.5 83H22C10 48 26 16 50 16C74 16 90 48 78 83H66.5M26 39C40 43 60 43 74 39M19 60C38 65 62 65 81 60'

function Line({ drawing }: { drawing: boolean }) {
  return (
    <g fill="none" strokeWidth="9" strokeLinecap="round" strokeLinejoin="round">
      {drawing ? (
        <>
          <path className="brand-line-rest" d={line} />
          <path className="brand-line-drawn" d={line} pathLength={1} />
        </>
      ) : (
        <path d={line} />
      )}
      <circle className="brand-dot" cx="50" cy="82" r="9.5" stroke="none" />
    </g>
  )
}

export function BrandMark({ drawing = false }: { drawing?: boolean }) {
  return (
    <svg
      className={drawing ? 'brand-mark is-drawing' : 'brand-mark'}
      viewBox="0 0 100 100"
      aria-hidden="true"
      focusable="false"
    >
      <rect width="100" height="100" rx="24" fill="var(--seal-ground)" />
      <g transform="translate(13.35 13.35) scale(0.733)" stroke="var(--seal-line)">
        <Line drawing={drawing} />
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

export function WorkingLine() {
  return (
    <svg className="working-line is-drawing" viewBox="4 6 92 92" aria-hidden="true" focusable="false">
      <g stroke="currentColor">
        <Line drawing />
      </g>
    </svg>
  )
}
