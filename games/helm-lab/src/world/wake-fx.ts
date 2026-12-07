// Port of games/helm-lab/wake_fx.gd: the Kelvin wake ribbon and the bow/oar spray pool.
//
// The wake is a stitched ribbon, not a field of drifting discs: every emission lays one flat quad
// astern, and each live quad is one slice of the ship-wave pattern at its own age. The pattern
// itself (19.47 deg divergence arms, cusp wavelets, transverse train, turbulent core) lives in
// `shaders/wake.ts`, which the caller owns; this module only supplies geometry, arc-length
// bookkeeping and the per-instance custom data:
//   x: age fraction, y: arc length at emission, z: speed at emission (m/s), w: half-width (m).
// Keeping the emission speed gives the wake real dispersive memory: a segment laid at 6 m/s keeps
// its 13 m transverse train after the ship has slowed to 2 m/s.
//
// Both pools advance once per simulation tick from `advanceTick()`, never from rendered frames, so
// pause and LabBridge stepping stay deterministic. A repeated tick stamp (same `elapsed`) is
// ignored, exactly like the Godot tick guard.
//
// The caller passes in `wakeMaterial` (usually the TSL wake shader material) instead of importing
// it, so this module has no dependency on `shaders/wake.ts`. Read `fx.arcNow` after each tick and
// push it into the shader's `uArcNow` uniform. Hull-length/beam uniforms are the caller's job too.
//
// Compatibility uploads the custom data as 16-bit halves in the Godot original; this port keeps
// the same arc rebasing so `arcNow` and the per-quad arc stay small for the whole session.

import type { Material } from 'three/webgpu'
import {
  Color,
  DynamicDrawUsage,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshBasicNodeMaterial,
  PlaneGeometry,
  SphereGeometry,
  Vector3,
} from 'three/webgpu'
import { clamp, smoothstep } from '../sim/math.ts'
import type { Telemetry } from '../sim/types.ts'
import { WaveSample } from '../sim/types.ts'
import { sampleFast, wrapTime } from '../sim/waves.ts'

export const MAX_WAKE = 64
export const MAX_SPRAY = 100
export const WAKE_LIFE = 6
export const SPRAY_LIFE = 0.85

/** Ticks between emissions while under way even when the ship has covered less than the spacing. */
export const WAKE_EMIT_TICKS = 10
export const WAKE_SPACING_MIN = 1.4
export const WAKE_MOVE_MIN = 1

/** See the header: 16-bit custom data means the arc bookkeeping has to stay small. */
export const ARC_REBASE_SPAN = 64

/** Each instance refreshes its wave height every fourth tick, staggered by index. */
export const WAKE_HEIGHT_STRIDE = 4

/** Beyond this horizontal distance from the hull an old quad keeps its last sampled height. */
export const WAKE_HEIGHT_NEAR_HULL = 32

/** `bowSlamImpact` is a relative bow entry speed in m/s; /4 matches the splash audio mix. */
export const SLAM_FULL_IMPACT = 4
export const SPRAY_SLAM_TRIGGER = 1.5
export const SPRAY_SPEED_MIN = 4.5
/** Full-strength spray speed: below it the emission ramps in smoothly. */
export const SPRAY_SPEED_FULL = 7.5

/** The stem anchor sits at the real bow waterline (0.485 L, just inboard of the stem). */
export const SPRAY_STEM_FRACTION = 0.485
export const SPRAY_EMIT_LIFT = 0.08
/** Target apex above the waterline: a low, clean arc that kisses the cutwater. */
export const SPRAY_APEX_LOW = 0.45
export const SPRAY_APEX_HIGH = 0.85
/** Lateral spawn half-width about the narrow stem cutwater. */
export const SPRAY_STEM_LATERAL_MIN = 0.08
export const SPRAY_STEM_LATERAL_MAX = 0.18
/** Outward launch speed per side, so droplets fan away from the port/starboard cheeks. */
export const SPRAY_OUTWARD_MIN = 0.7
export const SPRAY_OUTWARD_MAX = 1.7

/** The authored droplet's radius and half-height in the Godot original (a unit sphere here). */
const SPRAY_RADIUS = 0.075
const SPRAY_HALF_HEIGHT = 0.08

/** Bow spray is the same cel water: white flecks with a cool blue minority, never grey mist. */
const SPRAY_COLOR = new Color(0.945, 0.992, 1)
const SPRAY_SHADE_COLOR = new Color(0.55, 0.78, 0.9)
const HIDDEN_COLOR = new Color(1, 1, 1)

/** The two hull dimensions the wake ribbon needs; `ShipConfig` structurally satisfies it. */
export interface WakeHullConfig {
  readonly hull_length: number
  readonly hull_beam: number
}

export interface WakeFx {
  /** Both pools; add this once to the scene and let the caller's reset scope leave it alone. */
  readonly root: Group
  readonly wakeMesh: InstancedMesh
  readonly sprayMesh: InstancedMesh
  /** Rebased arc length after the last accepted tick, for the wake shader's `uArcNow`. */
  readonly arcNow: number
  readonly wakeEmitted: number
  readonly activeSprayCount: number
  /**
   * Advances both pools by one simulation tick. `hull` is the ship's render transform (world
   * matrix), and `elapsed` is the sim clock: the same `elapsed` twice is a no-op. `bowAnchorLocal`
   * is the hull-local stem waterline (pass null to use `0.485 * hull_length` ahead of the origin).
   */
  advanceTick(
    dt: number,
    hull: Matrix4,
    telemetry: Telemetry | null,
    config: WakeHullConfig | null,
    waveParams: Float64Array,
    elapsed: number,
    bowAnchorLocal: Vector3 | null,
  ): void
  reset(): void
  dispose(): void
  getWakeEmitted(): number
  getActiveSprayCount(): number
}

/** Builds the two pools. `wakeMaterial` stays caller-owned; it is never disposed here. */
export function createWakeFx(wakeMaterial: Material, config: WakeHullConfig): WakeFx {
  return new WakeFxPools(wakeMaterial, config)
}

class WakeFxPools implements WakeFx {
  readonly root = new Group()
  readonly wakeMesh: InstancedMesh
  readonly sprayMesh: InstancedMesh

  private readonly wakeGeometry: PlaneGeometry
  private readonly wakeData: Float32Array
  private readonly wakeAttribute: InstancedBufferAttribute
  private readonly sprayGeometry: SphereGeometry
  private readonly sprayMaterial: MeshBasicNodeMaterial

  private readonly wakeActive = new Uint8Array(MAX_WAKE)
  private readonly wakeAge = new Float64Array(MAX_WAKE)
  /** Stride-3 world position and horizontal heading per slot. */
  private readonly wakePos = new Float64Array(MAX_WAKE * 3)
  private readonly wakeForward = new Float64Array(MAX_WAKE * 3)
  private readonly wakeArcAtEmit = new Float64Array(MAX_WAKE)
  private readonly wakeSpeed = new Float64Array(MAX_WAKE)
  private readonly wakeHeight = new Float64Array(MAX_WAKE)
  private wakeCursor = 0
  private wakeEmittedCount = 0

  private readonly sprayActive = new Uint8Array(MAX_SPRAY)
  private readonly sprayAge = new Float64Array(MAX_SPRAY)
  private readonly sprayPos = new Float64Array(MAX_SPRAY * 3)
  private readonly sprayVel = new Float64Array(MAX_SPRAY * 3)
  private readonly sprayScale = new Float64Array(MAX_SPRAY)
  private sprayCursor = 0

  private arcLength = 0
  private arcOrigin = 0
  private arcNowValue = 0
  private lastEmitArc = -100
  private ticksSinceEmit = 0
  private tick = 0
  private lastElapsed = Number.NaN

  private hullLength: number
  private hullBeam: number
  private seaLevel = 0
  private readonly waveSample = new WaveSample()

  // Scratch objects: one instance of each, reused every tick (zero per-tick allocation).
  private readonly hullOrigin = new Vector3()
  private readonly forward = new Vector3()
  private readonly right = new Vector3()
  private readonly bowPoint = new Vector3()
  private readonly zeroMatrix = new Matrix4().makeScale(0.0001, 0.0001, 0.0001)
  private readonly instanceMatrix = new Matrix4()
  private readonly aft = new Vector3()
  private readonly lateral = new Vector3()
  private readonly basisX = new Vector3()
  private readonly basisY = new Vector3()
  private readonly basisZ = new Vector3()
  private readonly along = new Vector3()
  private readonly spraySide = new Vector3()
  private readonly sprayUp = new Vector3()
  private readonly reference = new Vector3()

  constructor(wakeMaterial: Material, config: WakeHullConfig) {
    this.hullLength = Math.max(config.hull_length, 4)
    this.hullBeam = Math.max(config.hull_beam, 1.5)
    this.zeroMatrix.setPosition(0, -60, 0)

    // One horizontal quad: the V, the wave trains and the foam are all drawn by the shader.
    this.wakeGeometry = new PlaneGeometry(1, 1)
    this.wakeGeometry.rotateX(-Math.PI / 2)
    this.wakeData = new Float32Array(MAX_WAKE * 4)
    this.wakeAttribute = new InstancedBufferAttribute(this.wakeData, 4)
    this.wakeAttribute.setUsage(DynamicDrawUsage)
    this.wakeGeometry.setAttribute('aWake', this.wakeAttribute)

    this.wakeMesh = new InstancedMesh(this.wakeGeometry, wakeMaterial, MAX_WAKE)
    this.wakeMesh.name = 'WakeFoam'
    this.wakeMesh.instanceMatrix.setUsage(DynamicDrawUsage)
    this.wakeMesh.frustumCulled = false
    this.wakeMesh.castShadow = false
    this.wakeMesh.receiveShadow = false
    this.wakeMesh.renderOrder = 2

    // A four-sided, two-ring sphere is an eight-face diamond: flat white water shards, not mist.
    this.sprayGeometry = new SphereGeometry(1, 4, 2)
    this.sprayMaterial = new MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      opacity: 0.92,
    })
    this.sprayMesh = new InstancedMesh(this.sprayGeometry, this.sprayMaterial, MAX_SPRAY)
    this.sprayMesh.name = 'BowSpray'
    this.sprayMesh.instanceMatrix.setUsage(DynamicDrawUsage)
    this.sprayMesh.frustumCulled = false
    this.sprayMesh.castShadow = false
    this.sprayMesh.receiveShadow = false
    this.sprayMesh.renderOrder = 3

    this.root.name = 'WakeFx'
    this.root.add(this.wakeMesh, this.sprayMesh)
    this.reset()
  }

  get arcNow(): number {
    return this.arcNowValue
  }

  get wakeEmitted(): number {
    return this.wakeEmittedCount
  }

  get activeSprayCount(): number {
    let live = 0
    for (let i = 0; i < MAX_SPRAY; i++) {
      if (this.sprayActive[i] !== 0) live += 1
    }
    return live
  }

  getWakeEmitted(): number {
    return this.wakeEmittedCount
  }

  getActiveSprayCount(): number {
    return this.activeSprayCount
  }

  reset(): void {
    this.wakeActive.fill(0)
    this.wakeAge.fill(0)
    this.wakePos.fill(0)
    this.wakeForward.fill(0)
    this.wakeArcAtEmit.fill(0)
    this.wakeSpeed.fill(0)
    this.wakeHeight.fill(0)
    this.wakeCursor = 0
    this.wakeEmittedCount = 0
    this.arcLength = 0
    this.arcOrigin = 0
    this.arcNowValue = 0
    this.lastEmitArc = -100
    this.ticksSinceEmit = 0
    this.tick = 0
    this.lastElapsed = Number.NaN
    this.seaLevel = 0
    this.wakeData.fill(0)
    this.wakeAttribute.needsUpdate = true
    for (let i = 0; i < MAX_WAKE; i++) this.wakeMesh.setMatrixAt(i, this.zeroMatrix)

    this.sprayActive.fill(0)
    this.sprayAge.fill(0)
    this.sprayPos.fill(0)
    this.sprayVel.fill(0)
    this.sprayScale.fill(0)
    this.sprayCursor = 0
    for (let i = 0; i < MAX_SPRAY; i++) {
      this.sprayMesh.setMatrixAt(i, this.zeroMatrix)
      this.sprayMesh.setColorAt(i, HIDDEN_COLOR)
    }
    this.wakeMesh.instanceMatrix.needsUpdate = true
    this.sprayMesh.instanceMatrix.needsUpdate = true
    if (this.sprayMesh.instanceColor !== null) this.sprayMesh.instanceColor.needsUpdate = true
  }

  dispose(): void {
    this.root.removeFromParent()
    this.root.remove(this.wakeMesh, this.sprayMesh)
    this.wakeMesh.dispose()
    this.sprayMesh.dispose()
    this.wakeGeometry.dispose()
    this.sprayGeometry.dispose()
    this.sprayMaterial.dispose()
    // The caller-owned `wakeMaterial` is deliberately not disposed here.
  }

  advanceTick(
    dt: number,
    hull: Matrix4,
    telemetry: Telemetry | null,
    config: WakeHullConfig | null,
    waveParams: Float64Array,
    elapsed: number,
    bowAnchorLocal: Vector3 | null,
  ): void {
    // Pause or a repeated bridge step leaves `elapsed` unchanged: never age twice.
    if (!Number.isFinite(elapsed) || elapsed === this.lastElapsed) return
    this.lastElapsed = elapsed
    this.tick += 1

    if (config !== null) {
      this.hullLength = Math.max(config.hull_length, 4)
      this.hullBeam = Math.max(config.hull_beam, 1.5)
    }
    const length = this.hullLength
    const beam = this.hullBeam
    const step = Math.max(dt, 0)
    const speed = telemetry === null ? 0 : Math.max(telemetry.speedMs, 0)
    this.arcLength += speed * step

    this.hullOrigin.setFromMatrixPosition(hull)
    this.forward.setFromMatrixColumn(hull, 2).negate()
    this.forward.y = 0
    if (this.forward.lengthSq() < 1e-6) this.forward.set(0, 0, -1)
    else this.forward.normalize()
    this.right.set(-this.forward.z, 0, this.forward.x)

    const wrappedT = wrapTime(elapsed)
    if (waveParams.length > 0) {
      // The Godot version averaged the eight buoyancy probes; this signature has no probe list, so
      // sample the water under the hull station instead. They agree within a few centimetres.
      sampleFast(waveParams, this.hullOrigin.x, this.hullOrigin.z, wrappedT, this.waveSample)
      this.seaLevel = this.waveSample.height
    } else {
      this.seaLevel = 0
    }

    if (telemetry !== null) {
      this.emitEffects(hull, telemetry, speed, length, beam, bowAnchorLocal)
    }
    this.ageWake(step, length, beam, waveParams, wrappedT)
    this.ageSpray(step)
  }

  private emitEffects(
    hull: Matrix4,
    telemetry: Telemetry,
    speed: number,
    length: number,
    beam: number,
    bowAnchorLocal: Vector3 | null,
  ): void {
    // Kelvin ribbon: one quad per emission, spaced by arc length so the ribbon stays continuous at
    // any speed, with a tick fallback so a slowly moving (or bridge-stepped) ship still emits.
    const spacing = Math.max(length * 0.14, WAKE_SPACING_MIN)
    const spaced = this.arcLength - this.lastEmitArc >= spacing
    if (speed > WAKE_MOVE_MIN && (spaced || this.ticksSinceEmit >= WAKE_EMIT_TICKS)) {
      const sternX = this.hullOrigin.x - this.forward.x * (length * 0.42)
      const sternY = this.seaLevel + 0.09
      const sternZ = this.hullOrigin.z - this.forward.z * (length * 0.42)
      this.emitWake(sternX, sternY, sternZ, this.forward.x, this.forward.z, speed)
      this.lastEmitArc = this.arcLength
      this.ticksSinceEmit = 0
    } else {
      this.ticksSinceEmit += 1
    }

    // Spray: a low, narrow fan off the stem. The launch speed is solved from a target apex, so
    // droplets arc just above the cutwater rather than showering the deck.
    const impact = telemetry.bowSlamImpact
    const speedDrive = smoothstep(SPRAY_SPEED_MIN, SPRAY_SPEED_FULL, speed)
    const slamDrive = smoothstep(SPRAY_SLAM_TRIGGER, SLAM_FULL_IMPACT, impact)
    const sprayDrive = Math.max(speedDrive, slamDrive)
    if (sprayDrive > 0.02) {
      const slam = clamp(impact / SLAM_FULL_IMPACT, 0, 1)
      if (bowAnchorLocal !== null) {
        this.bowPoint.copy(bowAnchorLocal).applyMatrix4(hull)
      } else {
        this.bowPoint
          .copy(this.hullOrigin)
          .addScaledVector(this.forward, length * SPRAY_STEM_FRACTION)
      }
      this.bowPoint.y = Math.max(this.seaLevel, this.hullOrigin.y) + SPRAY_EMIT_LIFT
      const count = clamp(Math.trunc(1 + sprayDrive * (2 + slam * 5) + 0.5), 1, 8)
      const apex = SPRAY_APEX_LOW + (SPRAY_APEX_HIGH - SPRAY_APEX_LOW) * slam
      const rise = Math.max(apex - SPRAY_EMIT_LIFT, 0.02)
      const launch = Math.sqrt(2 * 9.81 * rise)
      const lateral =
        SPRAY_STEM_LATERAL_MIN + (SPRAY_STEM_LATERAL_MAX - SPRAY_STEM_LATERAL_MIN) * slam
      const outward = SPRAY_OUTWARD_MIN + (SPRAY_OUTWARD_MAX - SPRAY_OUTWARD_MIN) * slam
      for (let k = 0; k < count; k++) {
        const jitter = Math.sin(this.tick * 1.7 + k * 2.3)
        const jitter2 = Math.cos(this.tick * 2.1 + k * 1.1)
        const side = jitter >= 0 ? 1 : -1
        const px = this.bowPoint.x + this.right.x * (jitter * lateral)
        const py = this.bowPoint.y + Math.abs(jitter2) * 0.04
        const pz = this.bowPoint.z + this.right.z * (jitter * lateral)
        const vx =
          this.forward.x * (speed * 0.18) +
          this.right.x * (side * outward * (0.6 + 0.4 * Math.abs(jitter)))
        const vy = launch * (0.92 + 0.08 * Math.abs(jitter2))
        const vz =
          this.forward.z * (speed * 0.18) +
          this.right.z * (side * outward * (0.6 + 0.4 * Math.abs(jitter)))
        this.spawnSpray(px, py, pz, vx, vy, vz, 0.45 + Math.abs(jitter) * 0.3)
      }
    }

    // Oar-catch micro-splash: fires only on the tick a stroke bites the water. Every jitter term
    // is sin/cos of the tick, so a bridge step repeats exactly.
    if (telemetry.rowEffort > 0 && telemetry.rowStrokePulse) {
      const oarReach = clamp(beam * 0.82, 2.7, 4.6)
      const lateralDist = beam * 0.45 + oarReach * 0.72
      const stations = telemetry.rowEffort >= 2 ? 3 : 2
      let lift = telemetry.rowEffort >= 2 ? 1 : 0.78
      if (telemetry.rowWinded) lift *= 0.62
      const stationStep = (0.32 * length) / Math.max(stations - 1, 1)
      const basePhase = this.tick * 1.9
      for (let sideIndex = 0; sideIndex < 2; sideIndex++) {
        const side = sideIndex === 0 ? -1 : 1
        for (let station = 0; station < stations; station++) {
          // Stations walk aft from just forward of midship (+0.18 L) to -0.14 L.
          const fwdOffset = 0.18 * length - stationStep * station
          const entryX =
            this.hullOrigin.x + this.right.x * (side * lateralDist) + this.forward.x * fwdOffset
          const entryZ =
            this.hullOrigin.z + this.right.z * (side * lateralDist) + this.forward.z * fwdOffset
          const phase = basePhase + side * 2.7 + station * 1.3
          for (let drop = 0; drop < 2; drop++) {
            const jitter = Math.sin(phase + drop * 2.1)
            const jitter2 = Math.cos(phase * 1.21 + drop * 1.7)
            const px = entryX + this.right.x * (jitter * 0.18) + this.forward.x * (jitter2 * 0.22)
            const pz = entryZ + this.right.z * (jitter * 0.18) + this.forward.z * (jitter2 * 0.22)
            const py = this.seaLevel + 0.14 + Math.abs(jitter2) * 0.09
            const vx =
              -this.forward.x * (1.2 + Math.abs(jitter)) +
              this.right.x * (side * (0.8 + Math.abs(jitter2) * 0.8))
            const vy = (1.6 + Math.abs(jitter) * 1.2) * lift
            const vz =
              -this.forward.z * (1.2 + Math.abs(jitter)) +
              this.right.z * (side * (0.8 + Math.abs(jitter2) * 0.8))
            this.spawnSpray(px, py, pz, vx, vy, vz, 0.55 + Math.abs(jitter2) * 0.3)
          }
        }
      }
    }
  }

  private emitWake(
    x: number,
    y: number,
    z: number,
    forwardX: number,
    forwardZ: number,
    speed: number,
  ): void {
    const index = this.wakeCursor
    const offset = index * 3
    this.wakeActive[index] = 1
    this.wakeAge[index] = 0
    this.wakePos[offset] = x
    this.wakePos[offset + 1] = y
    this.wakePos[offset + 2] = z
    this.wakeForward[offset] = forwardX
    this.wakeForward[offset + 1] = 0
    this.wakeForward[offset + 2] = forwardZ
    this.wakeArcAtEmit[index] = this.arcLength
    this.wakeSpeed[index] = speed
    this.wakeHeight[index] = this.seaLevel
    this.wakeCursor = (index + 1) % MAX_WAKE
    this.wakeEmittedCount += 1
  }

  private spawnSpray(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    scale: number,
  ): void {
    const index = this.sprayCursor
    const offset = index * 3
    this.sprayActive[index] = 1
    this.sprayAge[index] = 0
    this.sprayPos[offset] = x
    this.sprayPos[offset + 1] = y
    this.sprayPos[offset + 2] = z
    this.sprayVel[offset] = vx
    this.sprayVel[offset + 1] = vy
    this.sprayVel[offset + 2] = vz
    this.sprayScale[index] = scale
    this.sprayCursor = (index + 1) % MAX_SPRAY
  }

  private ageWake(
    dt: number,
    length: number,
    beam: number,
    waveParams: Float64Array,
    wrappedT: number,
  ): void {
    if (this.arcLength - this.arcOrigin > ARC_REBASE_SPAN) this.arcOrigin = this.arcLength
    const arcNow = this.arcLength - this.arcOrigin
    this.arcNowValue = arcNow
    const segLength = Math.max(length * 0.28, 3)
    const nearHullSq = WAKE_HEIGHT_NEAR_HULL * WAKE_HEIGHT_NEAR_HULL

    for (let i = 0; i < MAX_WAKE; i++) {
      if (this.wakeActive[i] === 0) continue
      const age = (this.wakeAge[i] ?? 0) + dt
      this.wakeAge[i] = age
      if (age >= WAKE_LIFE) {
        this.wakeActive[i] = 0
        this.wakeMesh.setMatrixAt(i, this.zeroMatrix)
        this.wakeAttribute.setXYZW(i, 0, 0, 0, 0)
        continue
      }

      const offset = i * 3
      const posX = this.wakePos[offset] ?? 0
      const posZ = this.wakePos[offset + 2] ?? 0
      const dx = posX - this.hullOrigin.x
      const dz = posZ - this.hullOrigin.z
      if (
        dx * dx + dz * dz <= nearHullSq &&
        (this.tick + i) % WAKE_HEIGHT_STRIDE === 0 &&
        waveParams.length > 0
      ) {
        sampleFast(waveParams, posX, posZ, wrappedT, this.waveSample)
        this.wakeHeight[i] = this.waveSample.height
      }

      const ageFraction = age / WAKE_LIFE
      const posY = (this.wakeHeight[i] ?? 0) + 0.09 + 0.02 * (1 - ageFraction)
      const forwardX = this.wakeForward[offset] ?? 0
      const forwardZ = this.wakeForward[offset + 2] ?? 0
      this.aft.set(-forwardX, 0, -forwardZ)
      this.lateral.set(this.aft.z, 0, -this.aft.x)
      const arcAtEmit = (this.wakeArcAtEmit[i] ?? 0) - this.arcOrigin
      const halfWidth = Math.max(
        beam * 0.65 + 0.42 * Math.max(arcNow - arcAtEmit + length * 0.5, 0),
        beam * 0.8,
      )
      this.basisX.copy(this.lateral).multiplyScalar(halfWidth * 2)
      this.basisY.set(0, 1, 0)
      this.basisZ.copy(this.aft).multiplyScalar(segLength)
      this.instanceMatrix
        .makeBasis(this.basisX, this.basisY, this.basisZ)
        .setPosition(posX, posY, posZ)
      this.wakeMesh.setMatrixAt(i, this.instanceMatrix)
      this.wakeAttribute.setXYZW(i, ageFraction, arcAtEmit, this.wakeSpeed[i] ?? 0, halfWidth)
    }

    this.wakeMesh.instanceMatrix.needsUpdate = true
    this.wakeAttribute.needsUpdate = true
  }

  private ageSpray(dt: number): void {
    const color = this.sprayMesh.instanceColor
    for (let i = 0; i < MAX_SPRAY; i++) {
      if (this.sprayActive[i] === 0) continue
      const age = (this.sprayAge[i] ?? 0) + dt
      this.sprayAge[i] = age
      if (age >= SPRAY_LIFE) {
        this.sprayActive[i] = 0
        this.sprayMesh.setMatrixAt(i, this.zeroMatrix)
        this.sprayMesh.setColorAt(i, HIDDEN_COLOR)
        continue
      }

      const offset = i * 3
      const velocityY = (this.sprayVel[offset + 1] ?? 0) - 9.81 * dt
      this.sprayVel[offset + 1] = velocityY
      const posX = (this.sprayPos[offset] ?? 0) + (this.sprayVel[offset] ?? 0) * dt
      const posY = (this.sprayPos[offset + 1] ?? 0) + velocityY * dt
      const posZ = (this.sprayPos[offset + 2] ?? 0) + (this.sprayVel[offset + 2] ?? 0) * dt
      this.sprayPos[offset] = posX
      this.sprayPos[offset + 1] = posY
      this.sprayPos[offset + 2] = posZ

      const t = age / SPRAY_LIFE
      const vx = this.sprayVel[offset] ?? 0
      const vy = this.sprayVel[offset + 1] ?? 0
      const vz = this.sprayVel[offset + 2] ?? 0
      const speed = Math.hypot(vx, vy, vz)
      const scale = (this.sprayScale[i] ?? 0) * (1 - t * 0.55)
      if (speed > 0.0001) this.along.set(vx / speed, vy / speed, vz / speed)
      else this.along.set(0, 1, 0)

      // Wind-torn streak: stretched along the flight path, thin across it.
      if (Math.abs(this.along.y) > 0.98) this.reference.set(0, 0, -1)
      else this.reference.set(0, 1, 0)
      this.spraySide.crossVectors(this.reference, this.along).normalize()
      this.sprayUp.crossVectors(this.spraySide, this.along)
      const across = scale * 0.58 * SPRAY_RADIUS
      this.basisX.copy(this.spraySide).multiplyScalar(across)
      this.basisY.copy(this.along).multiplyScalar(scale * (1 + 0.08 * speed) * SPRAY_HALF_HEIGHT)
      this.basisZ.copy(this.sprayUp).multiplyScalar(across)
      this.instanceMatrix
        .makeBasis(this.basisX, this.basisY, this.basisZ)
        .setPosition(posX, posY, posZ)
      this.sprayMesh.setMatrixAt(i, this.instanceMatrix)

      // Deterministic two-tone spray: one in four flecks carries the cool shade. Three r187's
      // instance colour is RGB only (no per-instance alpha), so the shrink to 45% over the short
      // lifetime is what makes a burst pop and vanish instead of becoming grey haze.
      const tint = i % 4 === 0 ? SPRAY_SHADE_COLOR : SPRAY_COLOR
      this.sprayMesh.setColorAt(i, tint)
    }

    this.sprayMesh.instanceMatrix.needsUpdate = true
    if (color !== null) color.needsUpdate = true
  }
}
