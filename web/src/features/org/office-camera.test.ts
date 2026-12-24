import { describe, expect, it } from 'vitest'
import {
  cameraPosition,
  fitShot,
  loweredWall,
  mixShot,
  nearestTurn,
  orbitAxes,
  type Shot,
  startOrbit,
  wallRise,
} from './office-camera.js'

const box = { width: 10.4, depth: 7.8, height: 0.7 }

function seen(shot: Shot, lens: { fov: number; aspect: number }) {
  const { away, right, up } = orbitAxes(shot.orbit)
  const eye = cameraPosition(shot)
  const tan = Math.tan((lens.fov * Math.PI) / 360)
  return [-1, 1].flatMap((x) =>
    [-1, 1].flatMap((z) =>
      [0, 1].map((y) => {
        const from = {
          x: (x * box.width) / 2 - eye.x,
          y: y * box.height - eye.y,
          z: (z * box.depth) / 2 - eye.z,
        }
        const dot = (axis: { x: number; y: number; z: number }) =>
          from.x * axis.x + from.y * axis.y + from.z * axis.z
        const depth = -dot(away)
        return { x: dot(right) / depth / (tan * lens.aspect), y: dot(up) / depth / tan }
      }),
    ),
  )
}

describe('fitting the floor in the frame', () => {
  it.each([
    [0.8, startOrbit],
    [1.2, startOrbit],
    [2.1, startOrbit],
    [1.2, { azimuth: 2.4, polar: 1.1 }],
    [1.2, { azimuth: 0, polar: 0.07 }],
  ])('shows every corner in a frame of aspect %f', (aspect, orbit) => {
    const lens = { fov: 26, aspect }
    const corners = seen(fitShot(box, lens, orbit), lens)
    const reach = Math.max(...corners.flatMap(({ x, y }) => [Math.abs(x), Math.abs(y)]))
    expect(reach).toBeLessThanOrEqual(1)
    expect(reach).toBeGreaterThan(0.85)
  })
})

describe('moving the camera', () => {
  const shot = (azimuth: number, distance: number): Shot => ({
    target: { x: 0, y: 0, z: 0 },
    distance,
    orbit: { azimuth, polar: 0.7 },
  })

  it('turns by the short way', () => {
    expect(nearestTurn(3, -3)).toBeCloseTo(-3 + Math.PI * 2)
    expect(mixShot(shot(3, 10), shot(-3, 20), 0.5)).toMatchObject({ distance: 15 })
    expect(mixShot(shot(3, 10), shot(-3, 20), 0.5).orbit.azimuth).toBeCloseTo(Math.PI)
  })

  it('lowers the walls between the camera and the floor and keeps the others', () => {
    expect(wallRise('south', 0)).toBeCloseTo(loweredWall)
    expect(wallRise('north', 0)).toBe(1)
    expect(wallRise('north', Math.PI)).toBeCloseTo(loweredWall)
    expect(wallRise('east', Math.PI / 2)).toBeCloseTo(loweredWall)
    expect(wallRise('west', Math.PI / 2)).toBe(1)
  })
})
