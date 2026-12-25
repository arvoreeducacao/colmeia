import { useState } from 'react'
import { initials } from '../../i18n/format.js'
import { personPhotoPath } from '../../ui/avatar.js'

export function PlanFace({
  person,
  cx,
  cy,
  r,
  clip,
}: {
  person: { id: string; name: string }
  cx: number
  cy: number
  r: number
  clip: string
}) {
  const [failedId, setFailedId] = useState<string | null>(null)
  return (
    <>
      <circle className="plan-face" cx={cx} cy={cy} r={r} />
      <text className="plan-initials" x={cx} y={cy + 3.5} textAnchor="middle">
        {initials(person.name)}
      </text>
      {failedId === person.id ? null : (
        <image
          href={personPhotoPath(person.id)}
          x={cx - r}
          y={cy - r}
          width={r * 2}
          height={r * 2}
          preserveAspectRatio="xMidYMid slice"
          clipPath={`url(#${clip})`}
          onError={() => setFailedId(person.id)}
        />
      )}
    </>
  )
}
