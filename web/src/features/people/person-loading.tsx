import type { CSSProperties } from 'react'
import { messages } from './messages.js'

const text = messages.person
const factSlots = ['position', 'level', 'team', 'leader', 'email', 'start']
const factWidths = ['62%', '40%', '54%', '58%', '70%', '48%']
const chainSlots = ['first', 'second']

function Bone({ width, height = 10 }: { width: string; height?: number }) {
  const style: CSSProperties = { width, height }
  return <span className="sk-bone" style={style} />
}

export function PersonPageLoading() {
  return (
    <div className="pp-page" role="status" aria-busy="true">
      <span className="e-visually-hidden">{text.loading}</span>
      <div className="pp-main sk-bones" aria-hidden="true">
        <div className="pp-hero">
          <span className="sk-bone pp-bone-avatar" />
          <div className="pp-hero-text pp-bone-lines">
            <Bone width="220px" height={22} />
            <Bone width="180px" />
          </div>
        </div>
        <div className="pp-section">
          <p className="pp-h">{text.about}</p>
          <div className="pp-facts">
            {factSlots.map((slot, index) => (
              <div key={slot} className="pp-fact pp-bone-lines">
                <Bone width="32%" height={8} />
                <Bone width={factWidths[index] ?? '50%'} />
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="pp-side sk-bones" aria-hidden="true">
        <div className="pp-section">
          <p className="pp-h">{text.chain}</p>
          {chainSlots.map((slot) => (
            <div key={slot} className="pp-bone-person">
              <span className="sk-bone sk-round pp-bone-ini" />
              <div className="pp-bone-lines">
                <Bone width="120px" />
                <Bone width="90px" height={8} />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
