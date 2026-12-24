export type Point3 = { x: number; y: number; z: number }
export type Orbit = { azimuth: number; polar: number }
export type Box = { width: number; depth: number; height: number }
export type Lens = { fov: number; aspect: number }
export type Shot = { target: Point3; distance: number; orbit: Orbit }

export const startOrbit: Orbit = { azimuth: -0.24, polar: 0.72 }

const dot = (a: Point3, b: Point3) => a.x * b.x + a.y * b.y + a.z * b.z

export function orbitAxes({ azimuth, polar }: Orbit): { away: Point3; right: Point3; up: Point3 } {
  const sinA = Math.sin(azimuth)
  const cosA = Math.cos(azimuth)
  const sinP = Math.sin(polar)
  const cosP = Math.cos(polar)
  return {
    away: { x: sinP * sinA, y: cosP, z: sinP * cosA },
    right: { x: cosA, y: 0, z: -sinA },
    up: { x: -cosP * sinA, y: sinP, z: -cosP * cosA },
  }
}

export function cameraPosition({ target, distance, orbit }: Shot): Point3 {
  const { away } = orbitAxes(orbit)
  return {
    x: target.x + away.x * distance,
    y: target.y + away.y * distance,
    z: target.z + away.z * distance,
  }
}

function corners({ width, depth, height }: Box): Point3[] {
  return [-1, 1].flatMap((x) =>
    [-1, 1].flatMap((z) => [0, height].map((y) => ({ x: (x * width) / 2, y, z: (z * depth) / 2 }))),
  )
}

export function fitShot(box: Box, lens: Lens, orbit: Orbit, margin = 0.03): Shot {
  const tanV = Math.tan((lens.fov * Math.PI) / 360) * (1 - margin * 2)
  const tanH = tanV * lens.aspect
  const { away, right, up } = orbitAxes(orbit)
  const points = corners(box)
  const target = { x: 0, y: 0, z: 0 }
  let distance = 0
  for (let round = 0; round < 8; round += 1) {
    const seen = points.map((point) => {
      const from = { x: point.x - target.x, y: point.y - target.y, z: point.z - target.z }
      return { u: dot(from, right), v: dot(from, up), w: dot(from, away) }
    })
    distance = Math.max(...seen.map(({ u, v, w }) => w + Math.max(Math.abs(u) / tanH, Math.abs(v) / tanV)))
    const across = seen.map(({ u, w }) => u / (distance - w))
    const along = seen.map(({ v, w }) => v / (distance - w))
    const shiftU = ((Math.min(...across) + Math.max(...across)) / 2) * distance
    const shiftV = ((Math.min(...along) + Math.max(...along)) / 2) * distance
    const forward = Math.max(0.2, Math.cos(orbit.polar))
    target.x += right.x * shiftU - (Math.sin(orbit.azimuth) * shiftV) / forward
    target.z += right.z * shiftU - (Math.cos(orbit.azimuth) * shiftV) / forward
  }
  return { target, distance, orbit }
}

const mix = (from: number, to: number, t: number) => from + (to - from) * t

export function nearestTurn(from: number, to: number): number {
  const turn = Math.PI * 2
  return to + Math.round((from - to) / turn) * turn
}

export function mixShot(from: Shot, to: Shot, t: number): Shot {
  return {
    target: {
      x: mix(from.target.x, to.target.x, t),
      y: mix(from.target.y, to.target.y, t),
      z: mix(from.target.z, to.target.z, t),
    },
    distance: mix(from.distance, to.distance, t),
    orbit: {
      azimuth: mix(from.orbit.azimuth, nearestTurn(from.orbit.azimuth, to.orbit.azimuth), t),
      polar: mix(from.orbit.polar, to.orbit.polar, t),
    },
  }
}

const normals = {
  north: { x: 0, z: -1 },
  south: { x: 0, z: 1 },
  west: { x: -1, z: 0 },
  east: { x: 1, z: 0 },
} as const

export const loweredWall = 0.16

export function wallRise(side: keyof typeof normals, azimuth: number): number {
  const normal = normals[side]
  const facing = normal.x * Math.sin(azimuth) + normal.z * Math.cos(azimuth)
  const t = Math.min(1, Math.max(0, (facing + 0.05) / 0.35))
  return mix(1, loweredWall, t * t * (3 - 2 * t))
}
