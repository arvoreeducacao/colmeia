import {
  AmbientLight,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  CylinderGeometry,
  DirectionalLight,
  Group,
  InstancedMesh,
  LineBasicMaterial,
  LineSegments,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  PCFShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  Quaternion,
  Raycaster,
  Scene,
  ShadowMaterial,
  SphereGeometry,
  Vector2,
  Vector3,
  WebGLRenderer,
} from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import {
  type Box,
  cameraPosition,
  fitShot,
  mixShot,
  type Orbit,
  type Shot,
  startOrbit,
  wallRise,
} from './office-camera.js'
import { type OfficeModel, type Paint, paints, type Seat, type Solid, type WallSide } from './office-scene.js'
import { easeOut } from './plan-viewport.js'

const unit = 0.01
const fov = 26
const flight = 520
const arrival = 900
const upAxis = new Vector3(0, 1, 0)
const clickReach = 14

export type Highlight = { x: number; y: number; width: number; depth: number; height: number } | null
export type Projected = { x: number; y: number; depth: number; visible: boolean }
export type Spot = { x: number; y: number; height: number; lean?: { x: number; y: number } }
export type FaceSpot = { deskId: string; x: number; y: number; height: number }

type Flight = { from: Shot; to: Shot; start: number; length: number; rise: boolean }

export type StageOptions = {
  host: HTMLElement
  still: boolean
  onFrame: () => void
  onLost: () => void
}

export function webglAvailable(): boolean {
  if (typeof document === 'undefined') return false
  try {
    return Boolean(document.createElement('canvas').getContext('webgl2'))
  } catch {
    return false
  }
}

function readColors(host: HTMLElement): Record<Paint, Color> {
  const probe = document.createElement('span')
  probe.hidden = true
  host.append(probe)
  const canvas = document.createElement('canvas')
  canvas.width = 1
  canvas.height = 1
  const context = canvas.getContext('2d', { willReadFrequently: true })
  const read = (paint: Paint): Color => {
    probe.style.color = paints[paint]
    if (!context) return new Color()
    context.fillStyle = getComputedStyle(probe).color
    context.fillRect(0, 0, 1, 1)
    const [red = 0, green = 0, blue = 0] = context.getImageData(0, 0, 1, 1).data
    return new Color().setRGB(red / 255, green / 255, blue / 255, 'srgb')
  }
  const colors = Object.fromEntries(
    (Object.keys(paints) as Paint[]).map((paint) => [paint, read(paint)]),
  ) as Record<Paint, Color>
  probe.remove()
  return colors
}

function geometryKey(solid: Solid): string {
  if (solid.shape === 'ball') return `ball:${solid.radius}`
  if (solid.shape === 'rod') return `rod:${solid.radius}:${solid.top ?? solid.radius}:${solid.height}`
  return solid.round ? `soft:${solid.width}:${solid.height}:${solid.depth}:${solid.round}` : 'box'
}

function geometryOf(solid: Solid): BufferGeometry {
  if (solid.shape === 'ball') return new SphereGeometry(solid.radius, 20, 14)
  if (solid.shape === 'rod')
    return new CylinderGeometry(
      solid.top ?? solid.radius,
      solid.radius,
      solid.height,
      solid.radius > 20 ? 48 : solid.radius > 4 ? 22 : 8,
    )
  if (!solid.round) return new BoxGeometry(1, 1, 1)
  return new RoundedBoxGeometry(solid.width, solid.height, solid.depth, 2, solid.round)
}

export class OfficeStage {
  private readonly host: HTMLElement
  private readonly still: boolean
  private readonly onFrame: () => void
  private readonly renderer: WebGLRenderer
  private readonly scene = new Scene()
  private readonly camera = new PerspectiveCamera(fov, 1, 0.1, 200)
  private readonly controls: OrbitControls
  private readonly sun = new DirectionalLight(0xffffff, 1)
  private readonly sky = new AmbientLight(0xffffff, 1)
  private readonly content = new Group()
  private readonly walls = new Map<WallSide, Group>()
  private readonly materials = new Map<Paint, MeshLambertMaterial>()
  private readonly lines = new LineBasicMaterial({ transparent: true, opacity: 0.9 })
  private readonly shade = new ShadowMaterial({ transparent: true, opacity: 0.12 })
  private readonly marker = new MeshBasicMaterial({ transparent: true, opacity: 0.16, depthWrite: false })
  private readonly pad = new MeshBasicMaterial({ transparent: true, opacity: 0.42 })
  private readonly markerLine = new LineBasicMaterial({ transparent: true })
  private readonly raycaster = new Raycaster()
  private readonly resizer: ResizeObserver
  private markerGroup: Group | null = null
  private seatMesh: InstancedMesh | null = null
  private seats: Seat[] = []
  private box: Box = { width: 1, depth: 1, height: 1 }
  private center = { x: 0, y: 0 }
  private fitted: Shot = { target: { x: 0, y: 0, z: 0 }, distance: 1, orbit: startOrbit }
  private flight: Flight | null = null
  private frame = 0
  private atFit = true
  private floorId: string | null = null
  private size = { width: 1, height: 1 }

  constructor({ host, still, onFrame, onLost }: StageOptions) {
    this.host = host
    this.still = still
    this.onFrame = onFrame
    this.renderer = new WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = PCFShadowMap
    this.renderer.shadowMap.autoUpdate = false
    const canvas = this.renderer.domElement
    canvas.className = 'office-3d-canvas'
    canvas.setAttribute('aria-hidden', 'true')
    canvas.addEventListener('webglcontextlost', onLost)
    host.prepend(canvas)

    this.controls = new OrbitControls(this.camera, canvas)
    this.controls.enableDamping = !still
    this.controls.dampingFactor = 0.12
    this.controls.screenSpacePanning = false
    this.controls.zoomToCursor = true
    this.controls.minPolarAngle = 0.06
    this.controls.maxPolarAngle = 1.32
    this.controls.zoomSpeed = 1.1
    this.controls.addEventListener('start', () => {
      this.flight = null
      this.atFit = false
    })
    this.controls.addEventListener('change', () => this.invalidate())
    canvas.style.touchAction = 'pan-y'

    this.sun.castShadow = true
    this.sun.shadow.mapSize.set(2048, 2048)
    this.sun.shadow.bias = -0.0004
    this.sun.shadow.normalBias = 0.018
    this.sun.shadow.radius = 3.2
    this.scene.add(this.content, this.sun, this.sun.target, this.sky)
    this.paint()

    this.resizer = new ResizeObserver(() => this.resize())
    this.resizer.observe(host)
    this.resize()
  }

  private material(paint: Paint): MeshLambertMaterial {
    const known = this.materials.get(paint)
    if (known) return known
    const glass = paint === 'glass'
    const material = new MeshLambertMaterial(
      glass ? { transparent: true, opacity: 0.2, depthWrite: false } : {},
    )
    this.materials.set(paint, material)
    return material
  }

  paint(): void {
    const colors = readColors(this.host)
    for (const paint of Object.keys(paints) as Paint[]) this.material(paint).color.copy(colors[paint])
    const dark = document.documentElement.dataset.theme === 'dark'
    this.lines.color.copy(colors.line)
    this.marker.color.copy(colors.mark)
    this.pad.color.copy(colors.mark)
    this.markerLine.color.copy(colors.mark)
    this.shade.opacity = dark ? 0.42 : 0.13
    this.sky.intensity = Math.PI * (dark ? 0.7 : 0.66)
    this.sun.intensity = Math.PI * (dark ? 0.62 : 0.43)
    this.invalidate()
  }

  private place(solid: Solid, matrix: Matrix4): Matrix4 {
    const turn = new Quaternion().setFromAxisAngle(upAxis, solid.turn ?? 0)
    const position = new Vector3(
      (solid.x - this.center.x) * unit,
      (solid.base + solid.height / 2) * unit,
      (solid.y - this.center.y) * unit,
    )
    const flat = solid.shape === 'box' && !solid.round
    const scale = flat
      ? new Vector3(solid.width * unit, solid.height * unit, solid.depth * unit)
      : new Vector3(unit, unit, unit)
    return matrix.compose(position, turn, scale)
  }

  private meshes(solids: readonly Solid[]): Group {
    const group = new Group()
    const batches = new Map<string, Solid[]>()
    for (const solid of solids) {
      const key = `${solid.paint}|${geometryKey(solid)}`
      const batch = batches.get(key)
      if (batch) batch.push(solid)
      else batches.set(key, [solid])
    }
    const matrix = new Matrix4()
    for (const batch of batches.values()) {
      const [first] = batch
      if (!first) continue
      const mesh = new InstancedMesh(geometryOf(first), this.material(first.paint), batch.length)
      batch.forEach((solid, index) => {
        mesh.setMatrixAt(index, this.place(solid, matrix))
      })
      const glass = first.paint === 'glass'
      mesh.castShadow = !glass && first.paint !== 'slab'
      mesh.receiveShadow = !glass
      mesh.renderOrder = glass ? 2 : 0
      group.add(mesh)
    }
    const lined = solids.filter((solid) => solid.lined && solid.shape === 'box')
    if (lined.length > 0) group.add(this.outline(lined, matrix))
    return group
  }

  private outline(solids: readonly Solid[], matrix: Matrix4): LineSegments {
    const points: number[] = []
    const corner = new Vector3()
    const pairs = [
      [0, 1],
      [2, 3],
      [4, 5],
      [6, 7],
      [0, 2],
      [1, 3],
      [4, 6],
      [5, 7],
      [0, 4],
      [1, 5],
      [2, 6],
      [3, 7],
    ] as const
    for (const solid of solids) {
      if (solid.shape !== 'box') continue
      this.place({ ...solid, round: 0 }, matrix)
      const at = (index: number) =>
        corner
          .set(index & 1 ? 0.5 : -0.5, index & 2 ? 0.5 : -0.5, index & 4 ? 0.5 : -0.5)
          .applyMatrix4(matrix)
      for (const [from, to] of pairs) {
        points.push(...at(from).toArray())
        points.push(...at(to).toArray())
      }
    }
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(points), 3))
    return new LineSegments(geometry, this.lines)
  }

  private clear(group: Group): void {
    group.traverse((node) => {
      if (node instanceof InstancedMesh) node.dispose()
      if (node instanceof Mesh || node instanceof LineSegments) node.geometry.dispose()
    })
    group.clear()
  }

  show(model: OfficeModel): void {
    const { bounds } = model
    this.clear(this.content)
    this.walls.clear()
    this.center = { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 }
    this.box = { width: bounds.width * unit, depth: bounds.height * unit, height: 0.7 }
    this.content.add(this.meshes(model.solids))
    for (const { side, solids } of model.walls) {
      const group = this.meshes(solids)
      this.walls.set(side, group)
      this.content.add(group)
    }
    this.seats = model.seats
    this.seatMesh = new InstancedMesh(
      new BoxGeometry(1, 1, 1),
      new MeshBasicMaterial({ colorWrite: false, depthWrite: false }),
      Math.max(1, model.seats.length),
    )
    this.seatMesh.count = model.seats.length
    this.seatMesh.visible = false
    const matrix = new Matrix4()
    model.seats.forEach((seat, index) => {
      this.seatMesh?.setMatrixAt(
        index,
        this.place({ shape: 'box', paint: 'mark', ...seat, base: 0, height: 62 }, matrix),
      )
    })
    this.content.add(this.seatMesh)
    const ground = new Mesh(new PlaneGeometry(this.box.width * 3, this.box.depth * 3), this.shade)
    ground.rotation.x = -Math.PI / 2
    ground.position.y = -12.5 * unit
    ground.receiveShadow = true
    this.content.add(ground)

    const reach = Math.hypot(this.box.width, this.box.depth) / 2 + 0.6
    this.sun.position.set(-reach * 0.75, reach * 1.7, reach * 0.55)
    this.sun.shadow.camera.left = -reach
    this.sun.shadow.camera.right = reach
    this.sun.shadow.camera.top = reach
    this.sun.shadow.camera.bottom = -reach
    this.sun.shadow.camera.near = 0.1
    this.sun.shadow.camera.far = reach * 4
    this.sun.shadow.camera.updateProjectionMatrix()

    this.measure()
    if (this.floorId === null) this.enter()
    else if (this.floorId !== model.floorId) this.rise()
    this.floorId = model.floorId
    this.renderer.shadowMap.needsUpdate = true
    this.invalidate()
  }

  private enter(): void {
    if (this.still) {
      this.apply(this.fitted)
      return
    }
    const above = fitShot(this.box, this.lens(), { azimuth: 0, polar: 0.07 })
    this.content.scale.y = 0.02
    this.apply(above)
    this.flight = { from: above, to: this.fitted, start: performance.now(), length: arrival, rise: true }
  }

  private rise(): void {
    this.atFit = true
    this.apply(this.fitted)
    if (this.still) return
    this.content.scale.y = 0.02
    this.flight = {
      from: this.fitted,
      to: this.fitted,
      start: performance.now(),
      length: flight,
      rise: true,
    }
  }

  private lens() {
    return { fov, aspect: this.size.width / this.size.height }
  }

  private measure(): void {
    this.fitted = fitShot(this.box, this.lens(), startOrbit)
    this.controls.minDistance = this.fitted.distance * 0.12
    this.controls.maxDistance = this.fitted.distance * 1.6
    this.controls.maxTargetRadius = Math.hypot(this.box.width, this.box.depth) / 2
    this.camera.near = this.fitted.distance / 60
    this.camera.far = this.fitted.distance * 5
    this.camera.updateProjectionMatrix()
  }

  private apply(shot: Shot): void {
    const { x, y, z } = cameraPosition(shot)
    this.controls.target.set(shot.target.x, shot.target.y, shot.target.z)
    this.camera.position.set(x, y, z)
    this.camera.lookAt(this.controls.target)
  }

  private current(): Shot {
    const { x, y, z } = this.controls.target
    return {
      target: { x, y, z },
      distance: this.controls.getDistance(),
      orbit: { azimuth: this.controls.getAzimuthalAngle(), polar: this.controls.getPolarAngle() },
    }
  }

  private flyTo(to: Shot): void {
    if (this.still) {
      this.apply(to)
    } else {
      this.content.scale.y = 1
      this.renderer.shadowMap.needsUpdate = true
      this.flight = { from: this.current(), to, start: performance.now(), length: flight, rise: false }
    }
    this.invalidate()
  }

  private aim(): Shot {
    return this.flight?.to ?? this.current()
  }

  zoomBy(factor: number): void {
    const from = this.aim()
    const distance = Math.min(
      this.controls.maxDistance,
      Math.max(this.controls.minDistance, from.distance / factor),
    )
    this.atFit = false
    this.flyTo({ ...from, distance })
  }

  turnBy(change: Orbit): void {
    const from = this.aim()
    const polar = Math.min(
      this.controls.maxPolarAngle,
      Math.max(this.controls.minPolarAngle, from.orbit.polar + change.polar),
    )
    this.atFit = false
    this.flyTo({ ...from, orbit: { azimuth: from.orbit.azimuth + change.azimuth, polar } })
  }

  fit(): void {
    this.atFit = true
    this.flyTo(this.fitted)
  }

  focus(spot: { x: number; y: number }, reach: number): void {
    const from = this.aim()
    const aspect = this.size.width / this.size.height
    const wanted = (reach * unit) / Math.tan((fov * Math.PI) / 360) / Math.min(1, aspect)
    this.atFit = false
    this.flyTo({
      orbit: { azimuth: from.orbit.azimuth, polar: Math.min(from.orbit.polar, 0.95) },
      distance: Math.min(from.distance, Math.max(this.controls.minDistance, wanted)),
      target: { x: (spot.x - this.center.x) * unit, y: 0.2, z: (spot.y - this.center.y) * unit },
    })
  }

  highlight(area: Highlight): void {
    if (this.markerGroup) {
      this.clear(this.markerGroup)
      this.scene.remove(this.markerGroup)
      this.markerGroup = null
    }
    if (area) {
      const group = new Group()
      const solid: Solid = {
        shape: 'box',
        paint: 'mark',
        x: area.x,
        y: area.y,
        width: area.width,
        depth: area.depth,
        base: 0,
        height: area.height,
      }
      const matrix = new Matrix4()
      const volume = new Mesh(new BoxGeometry(1, 1, 1), this.marker)
      volume.applyMatrix4(this.place(solid, matrix))
      volume.renderOrder = 3
      if (area.height < 4) volume.material = this.pad
      const edges = this.outline([{ ...solid, lined: true }], matrix)
      edges.material = this.markerLine
      edges.renderOrder = 4
      group.add(volume, edges)
      this.markerGroup = group
      this.scene.add(group)
    }
    this.invalidate()
  }

  project(spot: Spot): Projected {
    const azimuth = spot.lean ? this.controls.getAzimuthalAngle() : 0
    const x = spot.x + (spot.lean ? spot.lean.x * Math.sin(azimuth) : 0)
    const y = spot.y + (spot.lean ? spot.lean.y * Math.cos(azimuth) : 0)
    const point = new Vector3(
      (x - this.center.x) * unit,
      spot.height * unit * this.content.scale.y,
      (y - this.center.y) * unit,
    ).project(this.camera)
    return {
      x: ((point.x + 1) / 2) * this.size.width,
      y: ((1 - point.y) / 2) * this.size.height,
      depth: point.z,
      visible: point.z < 1 && Math.abs(point.x) < 1.1 && Math.abs(point.y) < 1.1,
    }
  }

  frameWidth(): number {
    return this.size.width
  }

  pixelsPerPlan(): number {
    const tall = 2 * Math.tan((fov * Math.PI) / 360) * this.controls.getDistance()
    return (this.size.height / tall) * unit
  }

  pick(at: { x: number; y: number }, faces: readonly FaceSpot[]): string | null {
    let best: { deskId: string; depth: number } | null = null
    for (const face of faces) {
      const spot = this.project(face)
      if (!spot.visible || Math.hypot(spot.x - at.x, spot.y - at.y) > clickReach) continue
      if (!best || spot.depth < best.depth) best = { deskId: face.deskId, depth: spot.depth }
    }
    if (best) return best.deskId
    if (!this.seatMesh) return null
    const pointer = new Vector2((at.x / this.size.width) * 2 - 1, 1 - (at.y / this.size.height) * 2)
    this.raycaster.setFromCamera(pointer, this.camera)
    this.seatMesh.visible = true
    const [hit] = this.raycaster.intersectObject(this.seatMesh, false)
    this.seatMesh.visible = false
    return hit?.instanceId === undefined ? null : (this.seats[hit.instanceId]?.deskId ?? null)
  }

  ground(at: { x: number; y: number }): { x: number; y: number } | null {
    const pointer = new Vector2((at.x / this.size.width) * 2 - 1, 1 - (at.y / this.size.height) * 2)
    this.raycaster.setFromCamera(pointer, this.camera)
    const { origin, direction } = this.raycaster.ray
    if (direction.y >= 0) return null
    const reach = -origin.y / direction.y
    return {
      x: (origin.x + direction.x * reach) / unit + this.center.x,
      y: (origin.z + direction.z * reach) / unit + this.center.y,
    }
  }

  private resize(): void {
    const width = Math.max(1, this.host.clientWidth)
    const height = Math.max(1, this.host.clientHeight)
    if (width === this.size.width && height === this.size.height) return
    this.size = { width, height }
    this.renderer.setSize(width, height)
    this.camera.aspect = width / height
    this.camera.updateProjectionMatrix()
    if (this.floorId !== null) {
      this.measure()
      if (this.flight && this.atFit) this.flight.to = this.fitted
      else if (this.atFit) this.apply(this.fitted)
    }
    this.render()
  }

  invalidate(): void {
    if (this.frame) return
    this.frame = requestAnimationFrame((now) => {
      this.frame = 0
      this.step(now)
    })
  }

  private step(now: number): void {
    if (this.flight) {
      const { from, to, start, length, rise } = this.flight
      const t = Math.min(1, Math.max(0, (now - start) / length))
      this.apply(mixShot(from, to, easeOut(t)))
      if (rise) {
        this.content.scale.y = Math.max(0.02, easeOut(t))
        this.renderer.shadowMap.needsUpdate = true
      }
      if (t >= 1) this.flight = null
      this.invalidate()
    } else if (this.controls.update()) {
      this.invalidate()
    }
    this.render()
  }

  private render(): void {
    const azimuth = this.controls.getAzimuthalAngle()
    for (const [side, group] of this.walls) {
      const rise = wallRise(side, azimuth)
      if (Math.abs(group.scale.y - rise) < 0.002) continue
      group.scale.y = rise
      this.renderer.shadowMap.needsUpdate = true
    }
    this.renderer.render(this.scene, this.camera)
    this.onFrame()
  }

  dispose(): void {
    cancelAnimationFrame(this.frame)
    this.resizer.disconnect()
    this.controls.dispose()
    if (this.markerGroup) this.clear(this.markerGroup)
    this.clear(this.content)
    for (const material of this.materials.values()) material.dispose()
    for (const material of [this.lines, this.shade, this.marker, this.pad, this.markerLine])
      material.dispose()
    this.renderer.dispose()
    this.renderer.domElement.remove()
  }
}
