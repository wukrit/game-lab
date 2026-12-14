// Track A2: thematic pirate-archipelago target props for Helm Lab.
//
// The sim owns hit points and destruction timing; this module owns the three-dimensional
// presentation. Each target kind is a small, hand-assembled prop (weathered raft, powder-keg
// cradle, coastal lookout, shore battery, and a bullseye lashed above the derelict hulk) built
// from a handful of shared procedural geometries. Every surface uses `createCelMaterial`, so the
// targets inherit Helm Lab's exact four-band sun ramp, linear-depth fog and shared shader
// program — no extra material variants, no baked colour literals.
//
// The `hulk` kind deliberately does not rebuild the derelict hull (view.ts already places that
// authored model); it only adds the unmistakable red-and-white bullseye board and crimson banner
// above the waterline so a player immediately reads it as a shootable target.
//
// Runtime rules:
//   * Floating props sample the same `sampleFast()` Gerstner field as the ocean, so they bob and
//     pitch with the swell instead of sliding across it.
//   * Damaged props list proportional to missing HP; destroyed props list 35 degrees and sink /
//     collapse over 1.4 s, then hide cleanly.
//   * HP pips and a warm hit-flash make damage legible from 150 m on a phone screen.
//   * No vector, quaternion, colour or object is allocated inside `sync()`.
//   * Cached Forma fitting geometries (`getMergedFitting`) are never tracked in the scope; only
//     this module's own geometries, materials and meshes are.

import type { ResourceScope } from '@lab/core'
import {
  AdditiveBlending,
  BoxGeometry,
  BufferGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  IcosahedronGeometry,
  LatheGeometry,
  type Material,
  Mesh,
  MeshBasicNodeMaterial,
  type Object3D,
  type Scene,
  Vector2,
} from 'three/webgpu'
import { getMergedFitting, isFormaAssetLoaded } from '../assets/forma-assets.ts'
import { type CelMaterialOptions, createCelMaterial } from '../shaders/cel-surface.ts'
import { clamp } from '../sim/math.ts'
import { WaveSample } from '../sim/types.ts'
import { sampleFast, wrapTime } from '../sim/waves.ts'
import type { WaveParams } from './cannon-fx.ts'

export type TargetVisualKind = 'barge' | 'kegs' | 'watch-nest' | 'fort-battery' | 'hulk'

export interface TargetVisualSpec {
  id: string
  kind: TargetVisualKind
  pos: { x: number; y: number; z: number }
  yaw: number
  /** True for a hull that rides the swell; false for a prop planted on land or a shelf. */
  floating: boolean
  /** Full-health pip budget. */
  maxHp: number
}

export interface TargetVisualState {
  id: string
  hp: number
  maxHp: number
  /** Ticks of warm hit-flash left on the clock; > 0 lights the target. */
  hitFlashTicks: number
  destroyed: boolean
}

export interface TargetMeshSet {
  readonly root: Group
  sync(
    states: readonly TargetVisualState[],
    waveParams: WaveParams,
    elapsed: number,
    dt: number,
  ): void
  /** Restore every prop to its pristine pose without rebuilding geometry. */
  reset(): void
  /** Idempotent teardown; GPU resources are owned by the `ResourceScope`. */
  dispose(): void
}

export const MAX_HIT_PIPS = 5

/** Sink / list animation length, seconds. */
const DESTROY_SECONDS = 1.4
/** Resting list at full damage, radians. */
const DAMAGE_LIST = 0.16
/** Final list of a destroyed prop, 35 degrees. */
const DESTROY_LIST = 0.611
const FLOATING_LEAN_SAMPLE = 1.3
const FLOATING_LEAN_GAIN = 0.55
const FLOATING_LEAN_LIMIT = 0.12

const PIP_SPACING = 0.42
const PIP_SIZE_X = 0.24
const PIP_SIZE_Y = 0.15
const PIP_SIZE_Z = 0.24

interface FlagPart {
  mesh: Mesh
  baseYaw: number
  phase: number
}

interface BuildResult {
  group: Group
  pipY: number
  flashY: number
  flashRadius: number
  flags: FlagPart[]
}

interface TargetKit {
  box: BoxGeometry
  cylinder: CylinderGeometry
  board: BufferGeometry
  keg: LatheGeometry
  flag: BufferGeometry
  flash: IcosahedronGeometry
  timber: Material
  timberDark: Material
  red: Material
  white: Material
  brass: Material
  iron: Material
  stone: Material
  orange: Material
  pipGold: Material
  pipRed: Material
  flashMat: Material
}

interface TargetInstance {
  spec: TargetVisualSpec
  group: Group
  pips: Mesh[]
  flash: Mesh
  flashRadius: number
  flags: FlagPart[]
  destroyed: boolean
  destroyAge: number
}

/**
 * Build every target prop and add the shared root to the scene. `specs` is usually derived from
 * the scenario's target list; the matching `TargetVisualState` array is fed to `sync()`.
 */
export function createTargetMeshes(
  scene: Scene,
  scope: ResourceScope,
  specs: readonly TargetVisualSpec[],
): TargetMeshSet {
  const kit = createKit(scope)
  const root = new Group()
  root.name = 'TargetMeshes'
  const instances: TargetInstance[] = []
  for (const spec of specs) {
    const instance = buildTarget(kit, spec)
    instances.push(instance)
    root.add(instance.group)
  }
  scene.add(root)
  return new TargetMeshController(root, instances, kit)
}

function createKit(scope: ResourceScope): TargetKit {
  const box = scope.track(new BoxGeometry(1, 1, 1))
  const cylinder = scope.track(new CylinderGeometry(1, 1, 1, 10))
  const board = scope.track(buildBoard())
  const keg = scope.track(
    new LatheGeometry(
      [
        new Vector2(0, -0.5),
        new Vector2(0.84, -0.5),
        new Vector2(0.95, -0.32),
        new Vector2(1, 0),
        new Vector2(0.95, 0.32),
        new Vector2(0.84, 0.5),
        new Vector2(0, 0.5),
      ],
      14,
    ),
  )
  const flag = scope.track(buildFlagGeometry())
  const flash = scope.track(new IcosahedronGeometry(1, 1))

  const cel = (albedo: string, extra: Partial<CelMaterialOptions> = {}): Material => {
    const handle = createCelMaterial({
      albedo,
      bandFloor: 0.32,
      bandStep: 0.24,
      ...extra,
    })
    scope.trackMaterial(handle.material)
    return handle.material
  }

  const pipGold = scope.trackMaterial(new MeshBasicNodeMaterial({ color: 0xffcf4d }))
  const pipRed = scope.trackMaterial(new MeshBasicNodeMaterial({ color: 0xff5544 }))
  const flashMat = scope.trackMaterial(
    new MeshBasicNodeMaterial({
      color: 0xffd08a,
      transparent: true,
      opacity: 0.8,
      depthWrite: false,
      blending: AdditiveBlending,
      side: DoubleSide,
    }),
  )

  return {
    box,
    cylinder,
    board,
    keg,
    flag,
    flash,
    timber: cel('#a26037', { plankMode: 2 }),
    timberDark: cel('#633527', { plankMode: 3 }),
    // Flat painted surfaces: the board and banner must stay readable from 150 m.
    red: cel('#e23b3b', { side: DoubleSide, bandFloor: 0.42 }),
    white: cel('#ffffff', {
      vertexColors: true,
      side: DoubleSide,
      bandFloor: 0.42,
      bandStep: 0.19,
    }),
    brass: cel('#d8ae52', { specular: 0.7, shininess: 24 }),
    iron: cel('#3f4247', { specular: 0.24, shininess: 14 }),
    stone: cel('#b69777', { masonry: true, bandFloor: 0.26 }),
    orange: cel('#ff7a1a', { side: DoubleSide, bandFloor: 0.45 }),
    pipGold,
    pipRed,
    flashMat,
  }
}

// Concentric painted staves, a thin brass binding and an ochre edge. Build the faces in
// one plane and one draw so the rings cannot z-fight or disappear from the back at distance.
function buildBoard(): BufferGeometry {
  const geometry = new BufferGeometry()
  const positions: number[] = []
  const colours: number[] = []
  const rings = [
    [0.12, 0xffbd42],
    [0.26, 0xb42127],
    [0.43, 0xffedc3],
    [0.62, 0xcf262c],
    [0.78, 0xfff0cf],
    [0.91, 0xd82e2c],
    [0.954, 0x4c2525],
    [1.0, 0xffbd54],
    [1.055, 0x633427],
  ] as const
  for (let i = 0; i < 48; i++) {
    const a = (i * Math.PI) / 24,
      b = ((i + 1) * Math.PI) / 24
    let inner = 0
    for (const [r, paint] of rings) {
      const c = new Color(paint).multiplyScalar(1 - 0.035 * (Math.floor(i / 2) % 4))
      const vertex = (rad: number, angle: number) => {
        positions.push(rad * Math.cos(angle), rad * Math.sin(angle), 0)
        colours.push(c.r, c.g, c.b)
      }
      vertex(inner, a)
      vertex(r, a)
      vertex(r, b)
      if (inner > 0) {
        vertex(inner, a)
        vertex(r, b)
        vertex(inner, b)
      }
      inner = r
    }
  }
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geometry.setAttribute('color', new Float32BufferAttribute(colours, 3))
  geometry.computeVertexNormals()
  return geometry
}

function buildFlagGeometry(): BufferGeometry {
  const geometry = new BufferGeometry()
  const positions: number[] = []
  // Split fly with two fluttering tails. The shared mesh still pivots at the flagpole.
  for (const sign of [1, -1]) {
    for (let i = 0; i < 6; i++) {
      const vertex = (u: number, edge: boolean) => {
        const x = u * (edge ? 1.44 : 0.89)
        positions.push(
          x,
          (edge ? sign * (0.48 - 0.09 * u) : 0) + Math.sin(x * 6) * 0.09,
          Math.sin(x * 4) * 0.17,
        )
      }
      vertex(i / 6, true)
      vertex(i / 6, false)
      vertex((i + 1) / 6, true)
      vertex((i + 1) / 6, true)
      vertex(i / 6, false)
      vertex((i + 1) / 6, false)
    }
  }
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geometry.computeVertexNormals()
  return geometry
}

function makeMesh(geometry: BufferGeometry, material: Material): Mesh {
  const mesh = new Mesh(geometry, material)
  mesh.castShadow = false
  mesh.receiveShadow = false
  return mesh
}

function addBox(
  kit: TargetKit,
  parent: Object3D,
  material: Material,
  x: number,
  y: number,
  z: number,
  sx: number,
  sy: number,
  sz: number,
  rx = 0,
  ry = 0,
  rz = 0,
): Mesh {
  const mesh = makeMesh(kit.box, material)
  mesh.position.set(x, y, z)
  mesh.scale.set(sx, sy, sz)
  mesh.rotation.set(rx, ry, rz)
  parent.add(mesh)
  return mesh
}

function addCylinder(
  kit: TargetKit,
  parent: Object3D,
  material: Material,
  x: number,
  y: number,
  z: number,
  sx: number,
  sy: number,
  sz: number,
  rx = 0,
  ry = 0,
  rz = 0,
): Mesh {
  const mesh = makeMesh(kit.cylinder, material)
  mesh.position.set(x, y, z)
  mesh.scale.set(sx, sy, sz)
  mesh.rotation.set(rx, ry, rz)
  parent.add(mesh)
  return mesh
}

function addBarrel(
  kit: TargetKit,
  parent: Object3D,
  x: number,
  y: number,
  z: number,
  radius: number,
  height: number,
  body: Material,
): void {
  const keg = makeMesh(kit.keg, body)
  keg.position.set(x, y, z)
  keg.scale.set(radius, height, radius)
  parent.add(keg)
  addCylinder(
    kit,
    parent,
    kit.iron,
    x,
    y + height * 0.31,
    z,
    radius * 1.04,
    height * 0.1,
    radius * 1.04,
  )
  addCylinder(
    kit,
    parent,
    kit.iron,
    x,
    y - height * 0.31,
    z,
    radius * 1.04,
    height * 0.1,
    radius * 1.04,
  )
}

/** Concentric red/white target board facing local +Z, with a timber backing frame. */
function addBullseye(
  kit: TargetKit,
  parent: Object3D,
  x: number,
  y: number,
  z: number,
  radius: number,
  facingYaw: number,
): void {
  const board = new Group()
  board.name = 'Bullseye'
  board.position.set(x, y, z)
  board.rotation.y = facingYaw

  const painted = makeMesh(kit.board, kit.white)
  painted.scale.setScalar(radius)
  board.add(painted)

  addBox(kit, board, kit.timberDark, 0, radius * 0.98, -0.07, radius * 2.2, 0.11, 0.1)
  addBox(kit, board, kit.timberDark, 0, -radius * 0.98, -0.07, radius * 2.2, 0.11, 0.1)
  addBox(kit, board, kit.timberDark, -radius * 0.98, 0, -0.07, 0.11, radius * 2.1, 0.1)
  addBox(kit, board, kit.timberDark, radius * 0.98, 0, -0.07, 0.11, radius * 2.1, 0.1)

  parent.add(board)
}

function addFlag(
  kit: TargetKit,
  parent: Object3D,
  x: number,
  y: number,
  z: number,
  scale: number,
  baseYaw: number,
  phase: number,
  material: Material = kit.red,
): FlagPart {
  const mesh = makeMesh(kit.flag, material)
  mesh.position.set(x, y, z)
  mesh.scale.setScalar(scale)
  mesh.rotation.y = baseYaw
  parent.add(mesh)
  return { mesh, baseYaw, phase }
}

// --- Kinds --------------------------------------------------------------------------------

function buildBarge(kit: TargetKit): BuildResult {
  const group = new Group()
  group.name = 'TargetBarge'
  const flags: FlagPart[] = []

  addBox(kit, group, kit.timberDark, 0, 0.14, 0, 3.6, 0.28, 2.7)
  for (let i = 0; i < 6; i++) {
    addBox(
      kit,
      group,
      i % 2 === 0 ? kit.timber : kit.timberDark,
      -1.45 + i * 0.58,
      0.33,
      0,
      0.5,
      0.1,
      2.6,
    )
  }
  addBox(kit, group, kit.timberDark, 0, 0.55, 1.28, 3.6, 0.16, 0.16)
  addBox(kit, group, kit.timberDark, 0, 0.55, -1.28, 3.6, 0.16, 0.16)
  addBox(kit, group, kit.timberDark, -1.78, 0.55, 0, 0.16, 0.16, 2.6)
  addBox(kit, group, kit.timberDark, 1.78, 0.55, 0, 0.16, 0.16, 2.6)

  addCylinder(kit, group, kit.timberDark, -1.2, -0.02, 0, 0.42, 2.6, 0.42, Math.PI / 2)
  addCylinder(kit, group, kit.timberDark, 1.2, -0.02, 0, 0.42, 2.6, 0.42, Math.PI / 2)

  addBarrel(kit, group, -1.15, 0.68, -0.65, 0.33, 0.75, kit.timberDark)
  addBarrel(kit, group, 1.15, 0.68, -0.65, 0.33, 0.75, kit.red)

  addCylinder(kit, group, kit.timberDark, -1.55, 1.6, 0.95, 0.07, 2.7, 0.07)
  flags.push(addFlag(kit, group, -1.55, 2.8, 0.95, 1, 0.5, 0.2))

  addCylinder(kit, group, kit.timberDark, 0, 1.12, 0.05, 0.09, 2.2, 0.09)
  addBullseye(kit, group, 0, 2.15, 0.1, 1.35, 0)

  return { group, pipY: 3.9, flashY: 2.15, flashRadius: 1.6, flags }
}

function buildKegs(kit: TargetKit): BuildResult {
  const group = new Group()
  group.name = 'TargetKegs'
  const flags: FlagPart[] = []

  addCylinder(kit, group, kit.timberDark, -0.7, 0.15, 0, 0.24, 2.2, 0.24, Math.PI / 2)
  addCylinder(kit, group, kit.timberDark, 0.7, 0.15, 0, 0.24, 2.2, 0.24, Math.PI / 2)
  addBox(kit, group, kit.timber, 0, 0.36, 0, 2.1, 0.22, 1.7)
  addBox(kit, group, kit.timberDark, 0, 0.55, 0.8, 2.2, 0.15, 0.15)
  addBox(kit, group, kit.timberDark, 0, 0.55, -0.8, 2.2, 0.15, 0.15)

  addBarrel(kit, group, -0.6, 0.9, 0.25, 0.38, 0.95, kit.red)
  addBarrel(kit, group, 0.6, 0.9, 0.15, 0.38, 0.95, kit.timber)
  addBarrel(kit, group, 0, 0.9, -0.55, 0.38, 0.95, kit.red)

  addCylinder(kit, group, kit.timberDark, 1, 1.5, 0.7, 0.06, 2.6, 0.06)
  flags.push(addFlag(kit, group, 1, 2.7, 0.7, 0.9, 0.8, 1.1, kit.orange))

  return { group, pipY: 2.35, flashY: 1.05, flashRadius: 1.15, flags }
}

function buildWatchNest(kit: TargetKit): BuildResult {
  const group = new Group()
  group.name = 'TargetWatchNest'
  const flags: FlagPart[] = []

  for (const lx of [-0.9, 0.9]) {
    for (const lz of [-0.9, 0.9]) {
      addCylinder(kit, group, kit.timberDark, lx, 1.2, lz, 0.09, 2.4, 0.09)
    }
  }
  addBox(kit, group, kit.timber, 0, 2.42, 0, 2.4, 0.24, 2.4)
  for (const lx of [-1.1, 1.1]) {
    for (const lz of [-1.1, 1.1]) {
      addCylinder(kit, group, kit.timberDark, lx, 2.76, lz, 0.05, 0.52, 0.05)
    }
  }
  addBox(kit, group, kit.timberDark, 0, 2.96, 1.2, 2.4, 0.1, 0.1)
  addBox(kit, group, kit.timberDark, 0, 2.96, -1.2, 2.4, 0.1, 0.1)
  addBox(kit, group, kit.timberDark, -1.2, 2.96, 0, 0.1, 0.1, 2.4)
  addBox(kit, group, kit.timberDark, 1.2, 2.96, 0, 0.1, 0.1, 2.4)
  for (let rung = 0; rung < 3; rung++) {
    addBox(kit, group, kit.timberDark, 0, 0.65 + rung * 0.55, 1.25, 0.72, 0.06, 0.08)
  }
  addBox(kit, group, kit.timber, 0.68, 2.78, 0.5, 0.55, 0.5, 0.55)

  addBullseye(kit, group, 0, 3.68, 0.62, 0.95, 0)
  addCylinder(kit, group, kit.timberDark, -0.95, 3.9, -0.8, 0.06, 2.6, 0.06)
  flags.push(addFlag(kit, group, -0.95, 5.05, -0.8, 1, 0.2, 2))

  return { group, pipY: 5.5, flashY: 3.68, flashRadius: 1.3, flags }
}

function buildFortBattery(kit: TargetKit): BuildResult {
  const group = new Group()
  group.name = 'TargetFortBattery'
  const flags: FlagPart[] = []

  addCylinder(kit, group, kit.stone, 0, 0.42, 0, 2.5, 0.85, 2.2)
  addCylinder(kit, group, kit.stone, 0, 0.9, 0, 2.2, 0.12, 1.9)

  const cannon = new Group()
  cannon.name = 'TargetCannon'
  cannon.position.set(0, 1.08, 0.1)
  cannon.rotation.y = -Math.PI / 2
  cannon.scale.setScalar(2.4)
  const barrelGeometry = isFormaAssetLoaded('fittings') ? getMergedFitting('cannon_barrel') : null
  const carriageGeometry = isFormaAssetLoaded('fittings')
    ? getMergedFitting('cannon_carriage')
    : null
  if (barrelGeometry !== null) {
    cannon.add(makeMesh(barrelGeometry, kit.iron))
  } else {
    addCylinder(kit, cannon, kit.iron, 0, 0.09, 0.12, 0.07, 0.62, 0.07, Math.PI / 2)
  }
  if (carriageGeometry !== null) {
    cannon.add(makeMesh(carriageGeometry, kit.timberDark))
  } else {
    addBox(kit, cannon, kit.timberDark, 0, 0.02, 0, 0.3, 0.16, 0.34)
  }
  group.add(cannon)

  addBarrel(kit, group, -1.75, 0.95, -0.7, 0.36, 0.9, kit.timber)
  addBarrel(kit, group, 1.75, 0.95, -0.7, 0.36, 0.9, kit.red)
  addBarrel(kit, group, 1.75, 1.68, -0.7, 0.32, 0.8, kit.red)

  addCylinder(kit, group, kit.timberDark, 0, 1.95, -1.15, 0.07, 2, 0.07)
  addBullseye(kit, group, 0, 2.95, -1.1, 0.95, 0)
  addCylinder(kit, group, kit.timberDark, 2.3, 1.9, -1, 0.06, 2.2, 0.06)
  flags.push(addFlag(kit, group, 2.3, 2.85, -1, 0.85, 0.7, 0.6))

  return { group, pipY: 4.35, flashY: 2.95, flashRadius: 1.5, flags }
}

function buildHulk(kit: TargetKit): BuildResult {
  const group = new Group()
  group.name = 'TargetHulkMarker'
  const flags: FlagPart[] = []

  addCylinder(kit, group, kit.timberDark, 0, 1.1, 0, 0.12, 2.2, 0.12)
  addBullseye(kit, group, 0, 2.2, 0, 1.9, 0)
  addCylinder(kit, group, kit.timberDark, 1.9, 3.6, 0.1, 0.07, 2.8, 0.07)
  flags.push(addFlag(kit, group, 1.9, 4.7, 0.1, 1.2, 0.4, 0.7))

  return { group, pipY: 5.2, flashY: 2.2, flashRadius: 2.2, flags }
}

const BUILDERS: Record<TargetVisualKind, (kit: TargetKit) => BuildResult> = {
  barge: buildBarge,
  kegs: buildKegs,
  'watch-nest': buildWatchNest,
  'fort-battery': buildFortBattery,
  hulk: buildHulk,
}

function buildTarget(kit: TargetKit, spec: TargetVisualSpec): TargetInstance {
  const built = BUILDERS[spec.kind](kit)
  const group = built.group
  group.position.set(spec.pos.x, spec.pos.y, spec.pos.z)
  group.rotation.set(0, spec.yaw, 0)

  const pips: Mesh[] = []
  for (let i = 0; i < MAX_HIT_PIPS; i++) {
    const pip = makeMesh(kit.box, kit.pipGold)
    pip.scale.set(PIP_SIZE_X, PIP_SIZE_Y, PIP_SIZE_Z)
    pip.position.set((i - (MAX_HIT_PIPS - 1) / 2) * PIP_SPACING, built.pipY, 0)
    pip.visible = false
    group.add(pip)
    pips.push(pip)
  }

  const flash = makeMesh(kit.flash, kit.flashMat)
  flash.position.set(0, built.flashY, 0)
  flash.scale.setScalar(built.flashRadius)
  flash.visible = false
  group.add(flash)

  return {
    spec,
    group,
    pips,
    flash,
    flashRadius: built.flashRadius,
    flags: built.flags,
    destroyed: false,
    destroyAge: 0,
  }
}

// --- Runtime ------------------------------------------------------------------------------

class TargetMeshController implements TargetMeshSet {
  readonly root: Group
  private readonly instances: readonly TargetInstance[]
  private readonly kit: TargetKit
  private readonly waveSample = new WaveSample()
  private disposed = false

  constructor(root: Group, instances: readonly TargetInstance[], kit: TargetKit) {
    this.root = root
    this.instances = instances
    this.kit = kit
  }

  sync(
    states: readonly TargetVisualState[],
    waveParams: WaveParams,
    elapsed: number,
    dt: number,
  ): void {
    const step = clamp(dt, 0, 0.1)
    const wrapped = wrapTime(elapsed)
    const hasWaves = waveParams.length > 0

    for (let i = 0; i < this.instances.length; i++) {
      const instance = this.instances[i]
      if (instance === undefined) continue
      const spec = instance.spec
      let hp = spec.maxHp
      let maxHp = Math.max(1, spec.maxHp)
      let hitFlash = 0
      let destroyed = false
      for (let s = 0; s < states.length; s++) {
        const state = states[s]
        if (state === undefined || state.id !== spec.id) continue
        hp = state.hp
        maxHp = Math.max(1, state.maxHp)
        hitFlash = state.hitFlashTicks
        destroyed = state.destroyed || state.hp <= 0
      }

      if (destroyed && !instance.destroyed) {
        instance.destroyed = true
        instance.destroyAge = 0
      } else if (!destroyed && instance.destroyed) {
        instance.destroyed = false
        instance.destroyAge = 0
        instance.group.visible = true
      }
      if (instance.destroyed) instance.destroyAge += step
      const progress = instance.destroyed ? clamp(instance.destroyAge / DESTROY_SECONDS, 0, 1) : 0

      let bob = 0
      let pitch = Math.sin(elapsed * 0.55 + i * 1.7) * 0.012
      let roll = 0
      if (spec.floating) {
        if (hasWaves) {
          sampleFast(waveParams, spec.pos.x, spec.pos.z, wrapped, this.waveSample)
          const height = this.waveSample.height
          bob = height
          sampleFast(
            waveParams,
            spec.pos.x + FLOATING_LEAN_SAMPLE,
            spec.pos.z,
            wrapped,
            this.waveSample,
          )
          const heightX = this.waveSample.height
          sampleFast(
            waveParams,
            spec.pos.x,
            spec.pos.z + FLOATING_LEAN_SAMPLE,
            wrapped,
            this.waveSample,
          )
          const heightZ = this.waveSample.height
          roll = clamp(
            (height - heightX) * FLOATING_LEAN_GAIN,
            -FLOATING_LEAN_LIMIT,
            FLOATING_LEAN_LIMIT,
          )
          pitch += clamp(
            (heightZ - height) * FLOATING_LEAN_GAIN,
            -FLOATING_LEAN_LIMIT,
            FLOATING_LEAN_LIMIT,
          )
        }
      } else {
        pitch = 0
      }

      const damage = clamp(1 - hp / maxHp, 0, 1)
      const sink = progress * (spec.floating ? 5 : 3.4)
      const list = damage * DAMAGE_LIST + progress * DESTROY_LIST
      instance.group.position.set(spec.pos.x, spec.pos.y + bob - sink, spec.pos.z)
      instance.group.rotation.set(pitch, spec.yaw, roll + list)
      instance.group.visible = !(instance.destroyed && progress >= 0.999)

      // HP pips only while damaged; a single remaining pip goes red.
      const showPips = !instance.destroyed && hp < maxHp - 0.0001
      const pipCount = showPips ? Math.max(1, Math.ceil((hp / maxHp) * MAX_HIT_PIPS)) : 0
      const pipMaterial = pipCount <= 1 ? this.kit.pipRed : this.kit.pipGold
      for (let p = 0; p < instance.pips.length; p++) {
        const pip = instance.pips[p]
        if (pip === undefined) continue
        const visible = p < pipCount
        pip.visible = visible
        if (visible) pip.material = pipMaterial
      }

      // Warm hit flash, fading over the last few ticks of the pulse.
      const flashOn = hitFlash > 0 && !instance.destroyed
      instance.flash.visible = flashOn
      if (flashOn) {
        const pulse = clamp(hitFlash / 6, 0, 1)
        const scale =
          instance.flashRadius * (1.05 + (1 - pulse) * 0.55 + Math.sin(hitFlash * 2.4) * 0.06)
        instance.flash.scale.setScalar(scale)
      }

      // Flag cloth sway; deterministic in elapsed time so pause/bridge steps freeze cleanly.
      for (let f = 0; f < instance.flags.length; f++) {
        const flag = instance.flags[f]
        if (flag === undefined) continue
        flag.mesh.rotation.y = flag.baseYaw + Math.sin(elapsed * 1.8 + flag.phase) * 0.22
      }
    }
  }

  reset(): void {
    for (let i = 0; i < this.instances.length; i++) {
      const instance = this.instances[i]
      if (instance === undefined) continue
      instance.destroyed = false
      instance.destroyAge = 0
      instance.group.visible = true
      instance.group.position.set(instance.spec.pos.x, instance.spec.pos.y, instance.spec.pos.z)
      instance.group.rotation.set(0, instance.spec.yaw, 0)
      instance.flash.visible = false
      for (let p = 0; p < instance.pips.length; p++) {
        const pip = instance.pips[p]
        if (pip !== undefined) pip.visible = false
      }
      for (let f = 0; f < instance.flags.length; f++) {
        const flag = instance.flags[f]
        if (flag !== undefined) flag.mesh.rotation.y = flag.baseYaw
      }
    }
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.root.removeFromParent()
  }
}
