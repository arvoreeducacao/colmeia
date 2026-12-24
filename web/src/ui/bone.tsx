import type { CSSProperties } from 'react'

export function Bone({
  width,
  height,
  round,
  className,
}: {
  width?: string
  height?: number
  round?: boolean
  className?: string
}) {
  const style: CSSProperties = {}
  if (width) style.width = width
  if (height) style.height = `${height}px`
  const base = round ? 'sk-bone sk-round' : 'sk-bone'
  return <i className={className ? `${base} ${className}` : base} style={style} />
}

const lineWidths = ['92%', '78%', '86%', '64%', '88%', '72%']

export function lineWidth(index: number): string {
  return lineWidths[index % lineWidths.length] as string
}

const nameWidths = ['168px', '124px', '196px', '140px', '180px', '112px']

export function nameWidth(index: number): string {
  return nameWidths[index % nameWidths.length] as string
}

export function slots(count: number, name: string): string[] {
  return Array.from({ length: count }, (_, index) => `${name}-${index}`)
}

export function Lines({ count, start = 0 }: { count: number; start?: number }) {
  return (
    <span className="sk-lines">
      {slots(count, 'line').map((key, index) => (
        <Bone key={key} width={lineWidth(index + start)} />
      ))}
    </span>
  )
}

export function NameBones({ index, avatar = false }: { index: number; avatar?: boolean }) {
  return (
    <span className="sk-name">
      {avatar ? <Bone round /> : null}
      <span className="sk-name-text">
        <Bone width={nameWidth(index)} height={12} />
        <Bone width={nameWidth(index + 3)} height={8} />
      </span>
    </span>
  )
}
