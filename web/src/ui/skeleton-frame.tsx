import type { ReactNode } from 'react'
import { Bone, Lines, slots } from './bone.js'

export type SkeletonFrame = {
  heading?: boolean | 'avatar'
  stats?: number
  tabs?: boolean
  filters?: boolean
  aside?: boolean
}

function HeadingBones({ avatar }: { avatar: boolean }) {
  return (
    <span className="sk-heading">
      {avatar ? <i className="sk-bone sk-avatar-lg" /> : null}
      <span className="sk-heading-text">
        {avatar ? null : <Bone width="96px" height={10} />}
        <Bone width="min(320px, 80%)" height={26} />
        <Bone width="min(420px, 100%)" height={12} />
      </span>
    </span>
  )
}

function StatsBones({ count }: { count: number }) {
  return (
    <span className="sk-stats">
      {slots(count, 'stat').map((key) => (
        <span key={key} className="sk-stats-item">
          <Bone width="56px" height={22} />
          <Bone width="min(120px, 100%)" height={10} />
        </span>
      ))}
    </span>
  )
}

function TabsBones() {
  return (
    <span className="sk-tabs">
      <Bone width="72px" height={12} />
      <Bone width="96px" height={12} />
      <Bone width="64px" height={12} />
    </span>
  )
}

function FilterBones() {
  return (
    <span className="sk-filters">
      <span className="sk-input sk-filter-search" />
      <span className="sk-input sk-filter-select" />
    </span>
  )
}

function AsideBones() {
  return (
    <span className="sk-aside">
      {slots(3, 'block').map((key, index) => (
        <span key={key} className="sk-aside-block">
          <Bone width="96px" height={12} />
          <Lines count={3} start={index} />
        </span>
      ))}
    </span>
  )
}

export function Framed({
  heading = false,
  stats = 0,
  tabs = false,
  filters = false,
  aside = false,
  children,
}: SkeletonFrame & { children: ReactNode }) {
  const main = (
    <>
      {heading ? <HeadingBones avatar={heading === 'avatar'} /> : null}
      {stats > 0 ? <StatsBones count={stats} /> : null}
      {tabs ? <TabsBones /> : null}
      {filters ? <FilterBones /> : null}
      {children}
    </>
  )
  if (!aside) return <span className="sk-frame">{main}</span>
  return (
    <span className="sk-with-aside">
      <span className="sk-frame">{main}</span>
      <AsideBones />
    </span>
  )
}
