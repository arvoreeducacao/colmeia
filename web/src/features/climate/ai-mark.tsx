import type { CSSProperties } from 'react'

const dots: { cx: number; cy: number; r: number; opacity?: number; gx: string; gy: string }[] = [
  { cx: 4.4, cy: 11.3, r: 0.9, opacity: 0.55, gx: '4.4px', gy: '-3.5px' },
  { cx: 6.4, cy: 9.5, r: 1.1, opacity: 0.75, gx: '2.4px', gy: '-1.7px' },
  { cx: 8.8, cy: 7.8, r: 1.35, gx: '0px', gy: '0px' },
  { cx: 11.6, cy: 5.6, r: 1.5, gx: '-2.8px', gy: '2.2px' },
  { cx: 10.8, cy: 9.9, r: 0.95, opacity: 0.85, gx: '-2px', gy: '-2.1px' },
]

export function AiMark({ working = false, large = false }: { working?: boolean; large?: boolean }) {
  const className = ['cw-mark', working ? 'cw-mark-working' : '', large ? 'cw-mark-lg' : '']
    .filter(Boolean)
    .join(' ')
  return (
    <svg className={className} viewBox="0 0 16 16" aria-hidden="true">
      {dots.map((dot) => (
        <circle
          key={`${dot.cx}-${dot.cy}`}
          cx={dot.cx}
          cy={dot.cy}
          r={dot.r}
          opacity={dot.opacity}
          style={{ '--gx': dot.gx, '--gy': dot.gy } as CSSProperties}
        />
      ))}
    </svg>
  )
}
