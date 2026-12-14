// Each Baku target has one mesh per surface. Keep its pennant, pips and flash
// separate so the flag can move and damage animation can run independently.
// The floating hull itself is rendered by the world. Only its marker lives here.
//
// Runtime rules:
//   * Floating props sample the same `sampleFast()` Gerstner field as the ocean, so they bob and
//     pitch with the swell instead of sliding across it.
//   * Damaged props list proportional to missing HP; destroyed props list 35 degrees and sink /
//     collapse over 1.4 s, then hide cleanly.
//   * HP pips and a warm hit-flash make damage legible from 150 m on a phone screen.
//   * No vector, quaternion, colour or object is allocated inside `sync()`.
//   * Cached model geometries are never tracked in the scope; only
//     this module's own geometries, materials and meshes are.

import type { ResourceScope } from '@lab/core'
import {
  AdditiveBlending,
  BoxGeometry,
  type BufferGeometry,
  DoubleSide,
  Group,
  IcosahedronGeometry,
  type Material,
  Mesh,
  MeshBasicNodeMaterial,
  type Object3D,
  type Scene,
} from 'three/webgpu'
import { getMergedGroups } from '../assets/model-assets.ts'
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

interface TargetKit {
  box: BoxGeometry
  flag: BufferGeometry
  flash: IcosahedronGeometry
  timber: Material
  timberDark: Material
  red: Material
  white: Material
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
  const flag = getMergedGroups('targets', 'pennant__').get('red')
  if (!flag) throw new Error('Missing Baku target pennant')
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
    iron: cel('#3f4247', { specular: 0.24, shininess: 14 }),
    stone: cel('#b69777', { masonry: true, bandFloor: 0.26 }),
    orange: cel('#ff7a1a', { side: DoubleSide, bandFloor: 0.45 }),
    pipGold,
    pipRed,
    flashMat,
  }
}

function makeMesh(geometry: BufferGeometry, material: Material): Mesh {
  const mesh = new Mesh(geometry, material)
  mesh.castShadow = false
  mesh.receiveShadow = false
  return mesh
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

// Anchors for the animated elements, in the model's local coordinates.
interface TargetLayout {
  name: string
  pipY: number
  flashY: number
  flashRadius: number
  pennant: [x: number, y: number, z: number, scale: number, yaw: number, phase: number]
}

const layouts: Record<TargetVisualKind, TargetLayout> = {
  barge: {
    name: 'TargetBarge',
    pipY: 3.9,
    flashY: 2.15,
    flashRadius: 1.6,
    pennant: [-1.55, 2.8, 0.95, 1, 0.5, 0.2],
  },
  kegs: {
    name: 'TargetKegs',
    pipY: 2.35,
    flashY: 1.05,
    flashRadius: 1.15,
    pennant: [1, 2.7, 0.7, 0.9, 0.8, 1.1],
  },
  'watch-nest': {
    name: 'TargetWatchNest',
    pipY: 5.5,
    flashY: 3.68,
    flashRadius: 1.3,
    pennant: [-0.95, 5.05, -0.8, 1, 0.2, 2],
  },
  'fort-battery': {
    name: 'TargetFortBattery',
    pipY: 4.35,
    flashY: 2.95,
    flashRadius: 1.5,
    pennant: [2.3, 2.85, -1, 0.85, 0.7, 0.6],
  },
  hulk: {
    name: 'TargetHulkMarker',
    pipY: 5.2,
    flashY: 2.2,
    flashRadius: 2.2,
    pennant: [1.9, 4.7, 0.1, 1.2, 0.4, 0.7],
  },
}

function buildTarget(kit: TargetKit, spec: TargetVisualSpec): TargetInstance {
  const built = layouts[spec.kind]
  const group = new Group()
  group.name = built.name
  const surfaces: Record<string, Material> = {
    timber: kit.timber,
    timberDark: kit.timberDark,
    iron: kit.iron,
    white: kit.white,
    red: kit.red,
    stone: kit.stone,
  }
  const meshes = getMergedGroups('targets', `${spec.kind}__`)
  if (!meshes.size) throw new Error(`Missing target ${spec.kind}`)
  for (const [key, geometry] of meshes) {
    const material = surfaces[key]
    if (!material) throw new Error(`Unknown target surface ${key}`)
    group.add(makeMesh(geometry, material))
  }
  const flag = addFlag(kit, group, ...built.pennant, spec.kind === 'kegs' ? kit.orange : kit.red)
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
    flags: [flag],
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
