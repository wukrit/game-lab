import RAPIER from '@dimforge/rapier3d-compat'
import { DEFAULT_ELEVATION_DEG, GunnerySystem } from './gunnery.ts'
import { harborLayout, QUAY_DEPTH, QUAY_HEIGHT, QUAY_WIDTH } from './harbor.ts'
import { HelmSim } from './helm-sim.ts'
import { contourPoint, wallSegments } from './island-shape.ts'
import {
  clamp,
  distanceVec3,
  identityQuat,
  quatFromAxisAngle,
  rotateVec3ByQuat,
  scaleVec3,
  vec3,
} from './math.ts'
import { createScenarioSpec } from './scenarios.ts'
import { ISLAND_ROCK_RATIO } from './seabed.ts'
import {
  type AimPreview,
  type BroadsideSide,
  createShipConfig,
  HelmInput,
  HullState,
  type Quat,
  type ScenarioId,
  type ScenarioSpec,
  type ShipConfig,
  shipConfigToDict,
  type Telemetry,
  type Vec3,
  WaveSample,
} from './types.ts'
import type { Harbor } from './voyage.ts'
import { buildParams, effectiveSeaState, sampleFast, sampleSurface, wrapTime } from './waves.ts'

/**
 * Rapier3D physics tier for helm-lab: the port of `world.gd` + `hull_body.gd`.
 *
 * Owns the open-sea proving ground (island sea stacks, the harbour jetty, the derelict hulk),
 * the dynamic floating slalom buoys and the ship hull. Every tick it publishes the post-solver
 * hull state to the pure sim (`helm-sim.ts`), asks it for the tick's buoyancy/sail/keel/rudder
 * impulses and applies them to the hull body. One `stepTick()` is one 1/60 s sim tick.
 *
 * Parity notes (mirroring the Godot docs' "deliberate engine details"):
 * - The body origin is the centre of mass even though the collision compound sits +0.2 m up, so
 *   the pure tier's world-aligned impulse offsets stay exact. Rapier's `applyImpulseAtPoint`
 *   takes a WORLD-SPACE point, so every offset is applied as `hullPos + offset`.
 * - The hull is a 4-collider compound (midbody box, bow wedge, stern wedge, keel fin). Every
 *   collider has zero density and the body gets one explicit `setAdditionalMassProperties` with
 *   the preset's mass and principal inertia, so Rapier uses the `ShipConfig` numbers verbatim
 *   instead of deriving mass from the compound.
 * - Island rock walls are pie-slice convex prisms along the bent analytic coastline
 *   (`island-shape.ts`), so the wall, the seabed and the visual cliff foot agree 1:1.
 * - Restitution uses the SOURCE constants: Rapier averages both bodies' restitution, and the
 *   Godot build halved every value exactly so Jolt's sum matched that average. Porting the
 *   source values (0.15 hull, 0.10 buoy/hulk) therefore reproduces the tuned bounce.
 * - The hull and every buoy have `setCanSleep(false)`: wave excitation never lets them settle.
 * - Buoy buoyancy is applied above the lowered centre of mass so struck buoys self-right.
 * - Telemetry is read after the solver from the body's post-step pose and velocities.
 */

/** One sim tick at the host's fixed 60 Hz. */
export const TICK_DT = 1 / 60
/** Gravity along -Y (m/s^2), matching the project's 3D gravity. */
export const GRAVITY_Y = -9.81

export const HULL_FRICTION = 0.25
export const HULL_RESTITUTION = 0.15
export const HULL_LINEAR_DAMP = 0.01
export const HULL_ANGULAR_DAMP = 0.02
export const HULL_BOX_Y = 0.2
export const HULL_BEAM_SCALE = 0.88
export const HULL_DRAFT_SCALE = 1.3
/** Fraction of the hull length, in the body's own -Z-forward frame. */
export const HULL_MID_Z_MIN = -0.28
export const HULL_MID_Z_MAX = 0.3
export const HULL_BOW_Z = -0.5
export const HULL_BOW_MID_Z = -0.39
export const HULL_STERN_Z = 0.5
/** Half-beams as a fraction of the ship's full beam, one per wedge station. */
export const HULL_BOW_ROOT_HALF_BEAM = 0.44
export const HULL_BOW_MID_HALF_BEAM = 0.25
export const HULL_STEM_HALF_BEAM = 0.05
export const HULL_STERN_ROOT_HALF_BEAM = 0.44
export const HULL_STERN_TIP_HALF_BEAM = 0.35
/** How far the forefoot lifts the bow wedge's bottom at the stem, in drafts. */
export const HULL_FORE_KEEL_RISE = 0.4
export const HULL_KEEL_BEAM_SCALE = 0.12
export const HULL_KEEL_LENGTH_SCALE = 0.35
export const HULL_KEEL_Z = 0.05
/** Contacts the hull reports per solver step: enough for one rock face plus a buoy. */
export const HULL_MAX_CONTACTS = 4

export const ISLAND_FRICTION = 0.8
export const ISLAND_RESTITUTION = 0
export const ISLAND_DEPTH = 3

export const HULK_FRICTION = 0.7
export const HULK_RESTITUTION = 0.1
export const HULK_HEIGHT = 3.4
export const HULK_SINK = 1.2

/** The jetty's piles reach the bottom of the swell trough: box spans y = -1.8 .. size.y - 1.8. */
export const LANDMARK_SINK = 1.8

export const BUOY_MASS = 85
export const BUOY_RADIUS = 0.65
export const BUOY_HEIGHT = 1.6
export const BUOY_COM_Y = -0.45
export const BUOY_APPLY_Y = 0.35
export const BUOY_FLOAT_Y = 0.35
export const BUOY_FRICTION = 0.3
export const BUOY_RESTITUTION = 0.1
export const BUOY_LINEAR_DAMP = 0.5
export const BUOY_ANGULAR_DAMP = 1.8
/** Vertical distance over which a buoy goes from dry to fully immersed. */
export const BUOY_IMMERSION_SPAN = 1.6
export const BUOY_LIFT_ACCEL = 24
export const BUOY_VERTICAL_DAMP = 4
export const BUOY_MAX_ACCEL = 30
/** Hard ceiling on one tick's buoyancy velocity change, so a struck buoy never explodes. */
export const BUOY_MAX_TICK_DV = 1
export const BUOY_TETHER_STIFFNESS = 1.6
export const BUOY_TETHER_DAMP = 1.2
export const BUOY_TETHER_MAX_TICK_DV = 0.18

/** One rigid-body pose for render interpolation and view readout. */
export interface BodyPose {
  pos: Vec3
  quat: Quat
  vel: Vec3
  angVel: Vec3
}

export interface HelmStepResult {
  /** Post-solver pose; reused every tick, do not retain. */
  hull: HullState
  /** Pose at the start of this tick, for render interpolation. */
  prevHull: HullState
  buoys: readonly BodyPose[]
  prevBuoys: readonly BodyPose[]
  telemetry: Telemetry
  contactCount: number
  lastContactImpulse: number
}

/** Live-input tick source: a persistent `HelmInput`, a snake_case dict or a camelCase partial. */
export type HelmInputSource = Partial<HelmInput> | Record<string, unknown>

/** Keys `HelmInput.applyDict` understands; their presence selects the dictionary path. */
const SNAKE_INPUT_KEYS: ReadonlySet<string> = new Set([
  'helm',
  'steer',
  'hoist',
  'throttle',
  'hoist_axis',
  'trim_axis',
  'auto_trim',
  'anchor',
  'handbrake',
  'back',
  'row_effort',
  'row',
])

const IDENTITY_ROTATION: Quat = identityQuat()
/** Local point buoyancy acts through: above the ballast centre of mass, so buoys self-right. */
const BUOY_APPLY_LOCAL: Vec3 = vec3(0, BUOY_APPLY_Y, 0)

function createBodyPose(): BodyPose {
  return { pos: vec3(), quat: identityQuat(), vel: vec3(), angVel: vec3() }
}

function copyPose(dst: BodyPose, src: BodyPose): void {
  dst.pos.x = src.pos.x
  dst.pos.y = src.pos.y
  dst.pos.z = src.pos.z
  dst.quat.x = src.quat.x
  dst.quat.y = src.quat.y
  dst.quat.z = src.quat.z
  dst.quat.w = src.quat.w
  dst.vel.x = src.vel.x
  dst.vel.y = src.vel.y
  dst.vel.z = src.vel.z
  dst.angVel.x = src.angVel.x
  dst.angVel.y = src.angVel.y
  dst.angVel.z = src.angVel.z
}

function readBodyPose(body: RAPIER.RigidBody, out: BodyPose): void {
  body.translation(out.pos)
  body.rotation(out.quat)
  body.linvel(out.vel)
  body.angvel(out.angVel)
}

/** Shortest-arc position/quaternion/velocity interpolation between two ticks. */
export function interpolatePose(
  prev: BodyPose,
  next: BodyPose,
  alpha: number,
  out: BodyPose,
): void {
  const a = clamp(alpha, 0, 1)
  out.pos.x = prev.pos.x + (next.pos.x - prev.pos.x) * a
  out.pos.y = prev.pos.y + (next.pos.y - prev.pos.y) * a
  out.pos.z = prev.pos.z + (next.pos.z - prev.pos.z) * a
  const sameHemisphere =
    prev.quat.x * next.quat.x +
      prev.quat.y * next.quat.y +
      prev.quat.z * next.quat.z +
      prev.quat.w * next.quat.w >=
    0
  const sign = sameHemisphere ? 1 : -1
  const qx = prev.quat.x + (next.quat.x * sign - prev.quat.x) * a
  const qy = prev.quat.y + (next.quat.y * sign - prev.quat.y) * a
  const qz = prev.quat.z + (next.quat.z * sign - prev.quat.z) * a
  const qw = prev.quat.w + (next.quat.w * sign - prev.quat.w) * a
  const qLength = Math.sqrt(qx * qx + qy * qy + qz * qz + qw * qw)
  if (qLength > 0) {
    out.quat.x = qx / qLength
    out.quat.y = qy / qLength
    out.quat.z = qz / qLength
    out.quat.w = qw / qLength
  } else {
    out.quat.x = prev.quat.x
    out.quat.y = prev.quat.y
    out.quat.z = prev.quat.z
    out.quat.w = prev.quat.w
  }
  out.vel.x = prev.vel.x + (next.vel.x - prev.vel.x) * a
  out.vel.y = prev.vel.y + (next.vel.y - prev.vel.y) * a
  out.vel.z = prev.vel.z + (next.vel.z - prev.vel.z) * a
  out.angVel.x = prev.angVel.x + (next.angVel.x - prev.angVel.x) * a
  out.angVel.y = prev.angVel.y + (next.angVel.y - prev.angVel.y) * a
  out.angVel.z = prev.angVel.z + (next.angVel.z - prev.angVel.z) * a
}

function readNumber(source: Record<string, unknown>, key: string, fallback: number): number {
  const value = source[key]
  if (value === undefined) return fallback
  const numeric = Number(value)
  return Number.isNaN(numeric) ? fallback : numeric
}

function readInt(source: Record<string, unknown>, key: string, fallback: number): number {
  return Math.trunc(readNumber(source, key, fallback))
}

function readBool(source: Record<string, unknown>, key: string, fallback: boolean): boolean {
  const value = source[key]
  return value === undefined ? fallback : Boolean(value)
}

let rapierReady: Promise<void> | null = null

/** Initialises the Rapier WASM module once per page; every world awaits the same promise. */
export function initRapier(): Promise<void> {
  if (!rapierReady) rapierReady = RAPIER.init()
  return rapierReady
}

/** Cylinder inertia about the ballast centre of mass: central tensor plus the parallel axis. */
function buoyInertia(): Vec3 {
  const axisInertia = 0.5 * BUOY_MASS * BUOY_RADIUS * BUOY_RADIUS
  const central = (BUOY_MASS * (3 * BUOY_RADIUS * BUOY_RADIUS + BUOY_HEIGHT * BUOY_HEIGHT)) / 12
  const parallelAxis = BUOY_MASS * BUOY_COM_Y * BUOY_COM_Y
  return vec3(central + parallelAxis, axisInertia, central + parallelAxis)
}

/** Clamps a vector to a maximum length the way Godot's `Vector3.limit_length` does. */
function limitLengthInPlace(v: Vec3, maxLength: number): void {
  const length = Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z)
  if (length <= maxLength || length === 0) return
  const scale = maxLength / length
  v.x *= scale
  v.y *= scale
  v.z *= scale
}

export class HelmWorld {
  readonly seed: number
  readonly scenario: ScenarioSpec
  readonly sim: HelmSim
  /** Pure broadside gunnery: stations, reloads, pooled balls and island target damage. */
  readonly gunnery: GunnerySystem
  /** The dynamic hull body (origin = centre of mass). */
  readonly hull: RAPIER.RigidBody
  readonly buoyBodies: readonly RAPIER.RigidBody[]

  /** Physics-tick counter, one per `stepTick()`. */
  physicsTickCount = 0
  /** Number of hull contact pairs Rapier reported in the last solver step (capped like Godot). */
  contactCount = 0
  /** Largest hull contact impulse in the last solver step (N.s). */
  lastContactImpulse = 0

  private readonly rapierWorld: RAPIER.World
  private readonly eventQueue: RAPIER.EventQueue
  private readonly hullColliderHandles: ReadonlySet<number>
  private readonly initialBuoyPositions: readonly Vec3[]
  private readonly prevHull = new HullState()
  private readonly hullState = new HullState()
  private readonly prevBuoys: BodyPose[]
  private readonly buoys: BodyPose[]
  private readonly liveInput = new HelmInput()
  private readonly dictInput = new HelmInput()
  private readonly buoyWaveSample = new WaveSample()
  private readonly stepResult: HelmStepResult
  private readonly renderPose: BodyPose = createBodyPose()
  private readonly renderBuoyPose: BodyPose = createBodyPose()
  private readonly impulseScratch: Vec3 = vec3()
  private readonly pointScratch: Vec3 = vec3()
  private readonly tetherScratch: Vec3 = vec3()
  private readonly applyOffsetScratch: Vec3 = vec3()
  private readonly bodyPosScratch: Vec3 = vec3()
  private readonly bodyVelScratch: Vec3 = vec3()
  private readonly bodyQuatScratch: Quat = identityQuat()
  /** Bound once so the per-tick gun callback never allocates. */
  private readonly applyRecoilImpulse = (impulse: Vec3, worldPoint: Vec3): void => {
    this.hull.applyImpulseAtPoint(impulse, worldPoint, true)
  }
  private disposed = false

  private constructor(seed: number, scenario: ScenarioSpec, config: ShipConfig) {
    this.seed = seed
    this.scenario = scenario
    this.sim = new HelmSim(seed, scenario, config)
    this.gunnery = new GunnerySystem(scenario, seed)
    this.syncGunneryTelemetry()

    this.rapierWorld = new RAPIER.World({ x: 0, y: GRAVITY_Y, z: 0 })
    this.rapierWorld.timestep = TICK_DT
    this.eventQueue = new RAPIER.EventQueue(true)

    this.buildIslands()
    this.buildLandmarks()
    this.buildHulk()
    const buoys = this.buildBuoys()
    this.buoyBodies = buoys.bodies
    this.initialBuoyPositions = buoys.initial
    this.hull = this.buildHull()
    this.hullColliderHandles = new Set(
      Array.from({ length: this.hull.numColliders() }, (_, i) => this.hull.collider(i).handle),
    )

    this.prevBuoys = this.buoyBodies.map(() => createBodyPose())
    this.buoys = this.buoyBodies.map(() => createBodyPose())
    for (let i = 0; i < this.buoys.length; i++) {
      const current = this.buoys[i]
      const previous = this.prevBuoys[i]
      if (!current || !previous) continue
      this.readBuoyPose(i, current)
      copyPose(previous, current)
    }
    this.readHullPose(this.hullState)
    this.prevHull.copyFrom(this.hullState)

    this.stepResult = {
      hull: this.hullState,
      prevHull: this.prevHull,
      buoys: this.buoys,
      prevBuoys: this.prevBuoys,
      telemetry: this.sim.telemetry,
      contactCount: 0,
      lastContactImpulse: 0,
    }
  }

  /**
   * Builds a fresh world. Rapier's WASM module is initialised once and cached, then every world
   * gets its own `RAPIER.World` so a reset starts from a clean island/narrow-phase state.
   */
  static async create(
    seed = 1,
    scenario: ScenarioId | ScenarioSpec = 'open-sea',
    config: Partial<ShipConfig> = {},
  ): Promise<HelmWorld> {
    await initRapier()
    const spec = typeof scenario === 'string' ? createScenarioSpec(scenario) : scenario
    const initialConfig: ShipConfig = { ...createShipConfig(), ...config }
    return new HelmWorld(seed, spec, initialConfig)
  }

  get config(): ShipConfig {
    return this.sim.config
  }

  /** Live tuning: pushes the clamped formula fields to the sim and mass/inertia to Rapier. */
  applyLiveConfig(partialConfig: Partial<ShipConfig>): void {
    this.sim.applyConfig(partialConfig)
    this.applyHullMassProperties()
  }

  setWindOverride(speedMs: number): void {
    this.applyLiveConfig({ wind_speed_override: speedMs })
  }

  setSeaStateOverride(seaState: number): void {
    this.applyLiveConfig({ sea_state_override: seaState })
  }

  /** Held live controls, used by `stepTick()` with no input source (a frame with no new input). */
  setInput(
    helm: number,
    hoistAxis: number,
    hoistTarget: number,
    trimAxis: number,
    autoTrim: boolean,
    anchor: boolean,
    back = false,
    rowEffort = 0,
  ): void {
    this.liveInput.setValues(
      helm,
      hoistAxis,
      hoistTarget,
      trimAxis,
      autoTrim,
      anchor,
      back,
      rowEffort,
    )
  }

  /** Current hull kinematic state (read-only snapshot reference). */
  getHullState(): HullState {
    return this.hullState
  }

  /** One tick from an optional bridge/benchmark input; an empty source means "live input". */
  stepTick(input?: HelmInputSource, dt = TICK_DT): HelmStepResult {
    if (this.disposed) throw new Error('HelmWorld.stepTick() called after dispose()')
    const helm = this.resolveInput(input)
    this.physicsTickCount += 1

    this.prevHull.copyFrom(this.hullState)
    for (let i = 0; i < this.buoys.length; i++) {
      const current = this.buoys[i]
      const previous = this.prevBuoys[i]
      if (current && previous) copyPose(previous, current)
    }
    this.readHullPose(this.hullState)

    const out = this.sim.computeStep(this.hullState, helm, dt)
    const origin = this.hullState.pos
    for (let i = 0; i < out.pointCount; i++) {
      const impulse = out.pointImpulses[i]
      const offset = out.pointOffsets[i]
      if (!impulse || !offset) continue
      // Godot takes a world-aligned offset from the body origin; Rapier takes a world point.
      this.impulseScratch.x = impulse.x
      this.impulseScratch.y = impulse.y
      this.impulseScratch.z = impulse.z
      this.pointScratch.x = origin.x + offset.x
      this.pointScratch.y = origin.y + offset.y
      this.pointScratch.z = origin.z + offset.z
      this.hull.applyImpulseAtPoint(this.impulseScratch, this.pointScratch, true)
    }
    const central = out.centralImpulse
    if (central.x !== 0 || central.y !== 0 || central.z !== 0) {
      this.hull.applyImpulse(central, true)
    }
    const torque = out.torqueImpulse
    if (torque.x !== 0 || torque.y !== 0 || torque.z !== 0) {
      this.hull.applyTorqueImpulse(torque, true)
    }

    this.stepBuoys(dt)

    if (this.rapierWorld.timestep !== dt) this.rapierWorld.timestep = dt
    this.rapierWorld.step(this.eventQueue)
    this.recordContacts(dt)

    this.readHullPose(this.hullState)
    for (let i = 0; i < this.buoys.length; i++) {
      const current = this.buoys[i]
      if (current) this.readBuoyPose(i, current)
    }
    this.sim.updatePostSolverTelemetry(this.hullState, dt)

    this.gunnery.step(
      dt,
      this.physicsTickCount,
      this.hullState,
      this.sim.config,
      this.scenario,
      this.currentWaveParams(),
      this.sim.elapsed,
      this.sim.telemetry.rollRateDegS,
      this.applyRecoilImpulse,
    )
    this.syncGunneryTelemetry()

    this.stepResult.contactCount = this.contactCount
    this.stepResult.lastContactImpulse = this.lastContactImpulse
    return this.stepResult
  }

  /** Place the vessel in the channel, ready to leave. Preserve time, weather and the crew's log. */
  moor(port: Harbor): void {
    const wave = this.buoyWaveSample
    sampleFast(this.currentWaveParams(), port.x, port.z, wrapTime(this.sim.elapsed), wave)
    this.forceHullPose(vec3(port.x, wave.height, port.z), (-port.heading * Math.PI) / 180)
    this.setInput(0, 0, 0, 0, this.sim.telemetry.autoTrim, false)
    Object.assign(this.sim.telemetry, {
      sailHoist: 0,
      reefStage: 'FURLED',
      sailBacked: false,
      sailBillow: 0,
      rudderAngleRad: 0,
      heelDeg: 0,
      pitchDeg: 0,
      rollRateDegS: 0,
      anchorDown: false,
      anchorDragging: false,
      anchorTension: 0,
      rowStamina: 1,
      rowWinded: false,
      rowEffort: 0,
      aground: false,
    })
    const { pos, quat, vel } = this.hullState
    this.sim.primeHull(pos, quat, vel)
  }

  /** Reposition the hull, keeping the interpolation history consistent. */
  forceHullPose(pos: Vec3, yaw: number, vel: Vec3 = vec3()): void {
    this.hull.setTranslation({ x: pos.x, y: pos.y, z: pos.z }, true)
    this.hull.setRotation(quatFromAxisAngle(vec3(0, 1, 0), yaw), true)
    this.hull.setLinvel(vel, true)
    this.hull.setAngvel(vec3(), true)
    this.readHullPose(this.hullState)
    this.prevHull.copyFrom(this.hullState)
  }

  /** Interpolated hull pose for the view between the previous and current physics ticks. */
  getHullRenderPose(alpha: number, out: BodyPose = this.renderPose): BodyPose {
    interpolatePose(this.prevHull, this.hullState, alpha, out)
    return out
  }

  /** Interpolated buoy pose for the view; out-of-range indices return a zeroed pose. */
  getBuoyRenderPose(index: number, alpha: number, out: BodyPose = this.renderBuoyPose): BodyPose {
    const previous = this.prevBuoys[index]
    const current = this.buoys[index]
    if (!previous || !current) {
      out.pos.x = 0
      out.pos.y = 0
      out.pos.z = 0
      out.quat.x = 0
      out.quat.y = 0
      out.quat.z = 0
      out.quat.w = 1
      out.vel.x = 0
      out.vel.y = 0
      out.vel.z = 0
      out.angVel.x = 0
      out.angVel.y = 0
      out.angVel.z = 0
      return out
    }
    interpolatePose(previous, current, alpha, out)
    return out
  }

  getTelemetry(): Telemetry {
    return this.sim.telemetry
  }

  /**
   * Fires the named broadside. `side` is `-1` for port and `+1` for starboard; the elevation and
   * traverse default to the level broadside. Returns false (and emits a `'dry-fire'` event on
   * `gunnery.lastEvents`) while that side is reloading or awash.
   */
  fireBroadside(
    side: BroadsideSide,
    elevationDeg: number = DEFAULT_ELEVATION_DEG,
    traverseDeg = 0,
  ): boolean {
    if (this.disposed) throw new Error('HelmWorld.fireBroadside() called after dispose()')
    return this.gunnery.fire(
      side,
      elevationDeg,
      traverseDeg,
      this.hullState,
      this.sim.config,
      this.currentWaveParams(),
      this.sim.elapsed,
      this.sim.telemetry.rollRateDegS,
    )
  }

  /** Horizon-stabilized firing solution for one broadside, with landing spot and target lock. */
  computeAimPreview(
    side: BroadsideSide,
    elevationDeg: number = DEFAULT_ELEVATION_DEG,
    traverseDeg = 0,
  ): AimPreview {
    return this.gunnery.computeAimPreview(
      side,
      elevationDeg,
      traverseDeg,
      this.hullState,
      this.sim.config,
      this.currentWaveParams(),
      this.sim.elapsed,
    )
  }

  getConfig(): ShipConfig {
    return shipConfigToDict(this.sim.config)
  }

  getPhysicsTickCount(): number {
    return this.physicsTickCount
  }

  getMaxBuoyDisplacement(): number {
    let maxDisplacement = 0
    for (let i = 0; i < this.buoyBodies.length; i++) {
      const body = this.buoyBodies[i]
      const initial = this.initialBuoyPositions[i]
      if (!body || !initial) continue
      const current = body.translation()
      maxDisplacement = Math.max(maxDisplacement, distanceVec3(current, initial))
    }
    return maxDisplacement
  }

  serialize(): Record<string, unknown> {
    return this.sim.serialize()
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.eventQueue.free()
    this.rapierWorld.free()
  }

  private buildIslands(): void {
    // One convex triangular prism per wall segment: Jolt never saw a concave hull and Rapier
    // gets the same 6 points, so the wall matches the chart and the drawn rock vertex for
    // vertex.
    const points = new Float32Array(18)
    for (const island of this.scenario.islands) {
      const body = this.rapierWorld.createRigidBody(
        RAPIER.RigidBodyDesc.fixed().setTranslation(island.pos.x, 0, island.pos.z),
      )
      const segments = wallSegments(island)
      const top = island.height + ISLAND_DEPTH
      for (let s = 0; s < segments; s++) {
        const a = contourPoint(island, s, ISLAND_ROCK_RATIO)
        const b = contourPoint(island, (s + 1) % segments, ISLAND_ROCK_RATIO)
        points[0] = 0
        points[1] = -ISLAND_DEPTH
        points[2] = 0
        points[3] = a.x
        points[4] = -ISLAND_DEPTH
        points[5] = a.y
        points[6] = b.x
        points[7] = -ISLAND_DEPTH
        points[8] = b.y
        points[9] = 0
        points[10] = top
        points[11] = 0
        points[12] = a.x
        points[13] = top
        points[14] = a.y
        points[15] = b.x
        points[16] = top
        points[17] = b.y
        const desc = RAPIER.ColliderDesc.convexHull(points)
        if (!desc) {
          throw new Error(`island "${island.id}" wall segment ${s} produced a degenerate hull`)
        }
        desc.setFriction(ISLAND_FRICTION).setRestitution(ISLAND_RESTITUTION)
        this.rapierWorld.createCollider(desc, body)
      }
    }
  }

  private buildLandmarks(): void {
    // The narrow pier and the wider landing share a fixed body.
    for (const landmark of this.scenario.landmarks) {
      if (!landmark.solid) continue
      const harbor = landmark.kind === 'jetty' ? harborLayout(landmark) : undefined
      const height = harbor ? LANDMARK_SINK + QUAY_HEIGHT : landmark.size.y
      const body = this.rapierWorld.createRigidBody(
        RAPIER.RigidBodyDesc.fixed()
          .setTranslation(landmark.pos.x, height * 0.5 - LANDMARK_SINK, landmark.pos.z)
          .setRotation(quatFromAxisAngle(vec3(0, 1, 0), landmark.yaw)),
      )
      const addBox = (width: number, length: number, offset: number) => {
        this.rapierWorld.createCollider(
          RAPIER.ColliderDesc.cuboid(width / 2, height / 2, length / 2)
            .setTranslation(0, 0, offset)
            .setFriction(HULK_FRICTION)
            .setRestitution(HULK_RESTITUTION),
          body,
        )
      }
      addBox(landmark.size.x, harbor?.length ?? landmark.size.z, harbor?.pierOffset ?? 0)
      if (harbor) addBox(QUAY_WIDTH, QUAY_DEPTH, harbor.quayOffset)
    }
  }

  private buildHulk(): void {
    const hulk = this.scenario.hulk
    if (!hulk) return
    const body = this.rapierWorld.createRigidBody(
      RAPIER.RigidBodyDesc.fixed()
        .setTranslation(hulk.pos.x, HULK_HEIGHT * 0.5 - HULK_SINK, hulk.pos.z)
        .setRotation(quatFromAxisAngle(vec3(0, 1, 0), hulk.yaw)),
    )
    this.rapierWorld.createCollider(
      RAPIER.ColliderDesc.cuboid(hulk.beam * 0.5, HULK_HEIGHT * 0.5, hulk.length * 0.5)
        .setFriction(HULK_FRICTION)
        .setRestitution(HULK_RESTITUTION),
      body,
    )
  }

  private buildBuoys(): { bodies: RAPIER.RigidBody[]; initial: Vec3[] } {
    const bodies: RAPIER.RigidBody[] = []
    const initial: Vec3[] = []
    const seaState = effectiveSeaState(this.scenario.seaState, this.sim.config.sea_state_override)
    const sample = new WaveSample()
    const inertia = buoyInertia()
    for (const buoy of this.scenario.buoys) {
      sampleSurface(buoy.pos.x, buoy.pos.z, wrapTime(0), seaState, sample)
      const body = this.rapierWorld.createRigidBody(
        RAPIER.RigidBodyDesc.dynamic()
          .setTranslation(buoy.pos.x, sample.height + BUOY_FLOAT_Y, buoy.pos.z)
          .setLinearDamping(BUOY_LINEAR_DAMP)
          .setAngularDamping(BUOY_ANGULAR_DAMP)
          .setCanSleep(false),
      )
      this.rapierWorld.createCollider(
        RAPIER.ColliderDesc.cylinder(BUOY_HEIGHT * 0.5, BUOY_RADIUS)
          .setDensity(0)
          .setFriction(BUOY_FRICTION)
          .setRestitution(BUOY_RESTITUTION),
        body,
      )
      // Ballast below the waterline: the body rights itself like a weighted float.
      body.setAdditionalMassProperties(
        BUOY_MASS,
        { x: 0, y: BUOY_COM_Y, z: 0 },
        inertia,
        IDENTITY_ROTATION,
        false,
      )
      body.recomputeMassPropertiesFromColliders()
      bodies.push(body)
      initial.push(vec3(buoy.pos.x, sample.height + BUOY_FLOAT_Y, buoy.pos.z))
    }
    return { bodies, initial }
  }

  private buildHull(): RAPIER.RigidBody {
    const config = this.sim.config
    const spawn = vec3(this.scenario.spawnPos.x, 0, this.scenario.spawnPos.z)
    const spawnQuat = quatFromAxisAngle(vec3(0, 1, 0), this.scenario.spawnYaw)
    const forward = rotateVec3ByQuat(vec3(0, 0, -1), spawnQuat)
    const initialVelocity = scaleVec3(forward, Math.max(this.scenario.initialSpeedMs, 0))

    const body = this.rapierWorld.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(spawn.x, spawn.y, spawn.z)
        .setRotation(spawnQuat)
        .setLinvel(initialVelocity.x, initialVelocity.y, initialVelocity.z)
        .setLinearDamping(HULL_LINEAR_DAMP)
        .setAngularDamping(HULL_ANGULAR_DAMP)
        .setCanSleep(false)
        .setCcdEnabled(true),
    )

    const [midbody, bow, stern, keel] = this.hullColliderDescs(config)
    for (const desc of [midbody, bow, stern, keel]) {
      this.rapierWorld.createCollider(desc, body)
    }

    // The colliders are massless, so the body's mass properties are exactly the preset's.
    body.setAdditionalMassProperties(
      config.mass,
      { x: 0, y: 0, z: 0 },
      { x: config.inertia_x, y: config.inertia_y, z: config.inertia_z },
      IDENTITY_ROTATION,
      false,
    )
    body.recomputeMassPropertiesFromColliders()
    return body
  }

  private hullColliderDescs(
    config: ShipConfig,
  ): [RAPIER.ColliderDesc, RAPIER.ColliderDesc, RAPIER.ColliderDesc, RAPIER.ColliderDesc] {
    const material = (desc: RAPIER.ColliderDesc): RAPIER.ColliderDesc =>
      desc
        .setDensity(0)
        .setFriction(HULL_FRICTION)
        .setRestitution(HULL_RESTITUTION)
        .setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS)
        .setContactForceEventThreshold(0)

    const length = config.hull_length
    const beam = config.hull_beam
    const draft = config.hull_draft
    const halfHeight = 0.5 * draft * HULL_DRAFT_SCALE
    const bottomY = HULL_BOX_Y - halfHeight
    const topY = HULL_BOX_Y + halfHeight

    const midbody = material(
      RAPIER.ColliderDesc.cuboid(
        beam * HULL_BEAM_SCALE * 0.5,
        halfHeight,
        length * (HULL_MID_Z_MAX - HULL_MID_Z_MIN) * 0.5,
      ).setTranslation(0, HULL_BOX_Y, length * (HULL_MID_Z_MIN + HULL_MID_Z_MAX) * 0.5),
    )

    const zRoot = length * HULL_MID_Z_MIN
    const zMid = length * HULL_BOW_MID_Z
    const zStem = length * HULL_BOW_Z
    const rootHalf = beam * HULL_BOW_ROOT_HALF_BEAM
    const midHalf = beam * HULL_BOW_MID_HALF_BEAM
    const stemHalf = beam * HULL_STEM_HALF_BEAM
    const stemBottomY = bottomY + HULL_FORE_KEEL_RISE * draft
    const bowPoints = new Float32Array([
      rootHalf,
      bottomY,
      zRoot,
      -rootHalf,
      bottomY,
      zRoot,
      rootHalf,
      topY,
      zRoot,
      -rootHalf,
      topY,
      zRoot,
      midHalf,
      topY,
      zMid,
      -midHalf,
      topY,
      zMid,
      stemHalf,
      stemBottomY,
      zStem,
      -stemHalf,
      stemBottomY,
      zStem,
      stemHalf,
      topY,
      zStem,
      -stemHalf,
      topY,
      zStem,
    ])
    const bowDesc = RAPIER.ColliderDesc.convexHull(bowPoints)
    if (!bowDesc) throw new Error('helm-lab bow wedge produced a degenerate hull')

    const sternZRoot = length * HULL_MID_Z_MAX
    const sternZTip = length * HULL_STERN_Z
    const sternRootHalf = beam * HULL_STERN_ROOT_HALF_BEAM
    const sternTipHalf = beam * HULL_STERN_TIP_HALF_BEAM
    const sternPoints = new Float32Array([
      sternRootHalf,
      bottomY,
      sternZRoot,
      -sternRootHalf,
      bottomY,
      sternZRoot,
      sternRootHalf,
      topY,
      sternZRoot,
      -sternRootHalf,
      topY,
      sternZRoot,
      sternTipHalf,
      bottomY,
      sternZTip,
      -sternTipHalf,
      bottomY,
      sternZTip,
      sternTipHalf,
      topY,
      sternZTip,
      -sternTipHalf,
      topY,
      sternZTip,
    ])
    const sternDesc = RAPIER.ColliderDesc.convexHull(sternPoints)
    if (!sternDesc) throw new Error('helm-lab stern wedge produced a degenerate hull')

    const keel = material(
      RAPIER.ColliderDesc.cuboid(
        beam * HULL_KEEL_BEAM_SCALE * 0.5,
        draft * 0.5,
        length * HULL_KEEL_LENGTH_SCALE * 0.5,
      ).setTranslation(0, -0.5 * draft, length * HULL_KEEL_Z),
    )

    return [midbody, material(bowDesc), material(sternDesc), keel]
  }

  private applyHullMassProperties(): void {
    const config = this.sim.config
    this.hull.setAdditionalMassProperties(
      config.mass,
      { x: 0, y: 0, z: 0 },
      { x: config.inertia_x, y: config.inertia_y, z: config.inertia_z },
      IDENTITY_ROTATION,
      true,
    )
    this.hull.recomputeMassPropertiesFromColliders()
  }

  private readHullPose(out: HullState): void {
    readBodyPose(this.hull, out)
    out.isSleeping = this.hull.isSleeping()
  }

  /** Current sea-state wave table (built once at startup if the sim has not stepped yet). */
  private currentWaveParams(): Float64Array {
    if (this.sim.waveParams.length > 0) return this.sim.waveParams
    return buildParams(
      effectiveSeaState(this.scenario.seaState, this.sim.config.sea_state_override),
    )
  }

  /** Publishes the gunnery summary fields the HUD/bench tiers read from `Telemetry`. */
  private syncGunneryTelemetry(): void {
    const telemetry = this.sim.telemetry
    telemetry.targetsHit = this.gunnery.targetsHit
    telemetry.targetsDestroyed = this.gunnery.targetsDestroyed
    telemetry.targetsTotal = this.gunnery.targets.length
    telemetry.portReload = this.gunnery.portReload
    telemetry.starboardReload = this.gunnery.starboardReload
    telemetry.portAwash = this.gunnery.portAwash
    telemetry.starboardAwash = this.gunnery.starboardAwash
  }

  private readBuoyPose(index: number, out: BodyPose): void {
    const body = this.buoyBodies[index]
    if (!body) return
    readBodyPose(body, out)
  }

  /**
   * Floating slalom buoys: clamped wave buoyancy above the ballast centre of mass plus a gentle
   * horizontal rope tether back toward the spawn mark, so they bob, sway and scatter when struck.
   */
  private stepBuoys(dt: number): void {
    if (this.buoyBodies.length === 0) return
    const wrappedT = wrapTime(this.sim.elapsed)
    const seaState = effectiveSeaState(this.scenario.seaState, this.sim.config.sea_state_override)
    let waveParams = this.sim.waveParams
    if (waveParams.length === 0) waveParams = buildParams(seaState)
    const sample = this.buoyWaveSample
    const tether = this.tetherScratch
    const applyOffset = this.applyOffsetScratch
    const pos = this.bodyPosScratch
    const vel = this.bodyVelScratch
    for (let i = 0; i < this.buoyBodies.length; i++) {
      const body = this.buoyBodies[i]
      const initial = this.initialBuoyPositions[i]
      if (!body || !initial) continue
      body.translation(pos)
      body.linvel(vel)
      sampleFast(waveParams, pos.x, pos.z, wrappedT, sample)

      const depth = sample.height - pos.y
      if (depth > 0) {
        const submerged = clamp(depth / BUOY_IMMERSION_SPAN, 0, 1)
        const relativeVy = vel.y - sample.velocity.y
        const lift = BUOY_LIFT_ACCEL * submerged
        const dampAccel = clamp(-relativeVy * BUOY_VERTICAL_DAMP, -BUOY_MAX_ACCEL, BUOY_MAX_ACCEL)
        const tickDv = clamp((lift + dampAccel) * dt, -BUOY_MAX_TICK_DV, BUOY_MAX_TICK_DV)
        this.impulseScratch.x = 0
        this.impulseScratch.y = tickDv * body.mass()
        this.impulseScratch.z = 0
        // Godot applies the impulse at `basis * (0, BUOY_APPLY_Y, 0)`: a world point.
        applyOffset.x = BUOY_APPLY_LOCAL.x
        applyOffset.y = BUOY_APPLY_LOCAL.y
        applyOffset.z = BUOY_APPLY_LOCAL.z
        rotateVec3ByQuatInPlace(applyOffset, body.rotation(this.bodyQuatScratch))
        this.pointScratch.x = pos.x + applyOffset.x
        this.pointScratch.y = pos.y + applyOffset.y
        this.pointScratch.z = pos.z + applyOffset.z
        body.applyImpulseAtPoint(this.impulseScratch, this.pointScratch, true)
      }

      tether.x = (initial.x - pos.x) * BUOY_TETHER_STIFFNESS - vel.x * BUOY_TETHER_DAMP
      tether.y = 0
      tether.z = (initial.z - pos.z) * BUOY_TETHER_STIFFNESS - vel.z * BUOY_TETHER_DAMP
      const massDt = body.mass() * dt
      tether.x *= massDt
      tether.y *= massDt
      tether.z *= massDt
      limitLengthInPlace(tether, BUOY_TETHER_MAX_TICK_DV * body.mass())
      if (tether.x !== 0 || tether.y !== 0 || tether.z !== 0) {
        body.applyImpulse(tether, true)
      }
    }
  }

  private recordContacts(dt: number): void {
    let count = 0
    let maxImpulse = 0
    this.eventQueue.drainContactForceEvents((event) => {
      if (
        !this.hullColliderHandles.has(event.collider1()) &&
        !this.hullColliderHandles.has(event.collider2())
      ) {
        return
      }
      count += 1
      // `maxForceMagnitude()` is the strongest contact point's force; force * dt is that
      // point's impulse, matching Godot's per-contact `get_contact_impulse()` (N.s).
      const impulse = event.maxForceMagnitude() * dt
      if (impulse > maxImpulse) maxImpulse = impulse
    })
    this.contactCount = Math.min(count, HULL_MAX_CONTACTS)
    this.lastContactImpulse = maxImpulse
  }

  private resolveInput(source?: HelmInputSource): HelmInput {
    if (source === undefined) return this.liveInput
    if (source instanceof HelmInput) return source
    const record = source as Record<string, unknown>
    const keys = Object.keys(record)
    if (keys.length === 0) return this.liveInput
    let dictionaryStyle = false
    for (const key of keys) {
      if (SNAKE_INPUT_KEYS.has(key)) {
        dictionaryStyle = true
        break
      }
    }
    const target = this.dictInput
    if (dictionaryStyle) {
      target.applyDict(record)
      return target
    }
    target.setValues(
      readNumber(record, 'helm', target.helm),
      readNumber(record, 'hoistAxis', target.hoistAxis),
      Object.hasOwn(record, 'hoistTarget')
        ? readNumber(record, 'hoistTarget', target.hoistTarget)
        : target.hoistTarget,
      readNumber(record, 'trimAxis', target.trimAxis),
      readBool(record, 'autoTrim', target.autoTrim),
      readBool(record, 'anchor', target.anchor),
      readBool(record, 'back', target.back),
      readInt(record, 'rowEffort', target.rowEffort),
    )
    return target
  }
}

/** Wraps `initRapier()` + `HelmWorld.create()` the way the other games expose their sims. */
export async function createHelmWorld(
  seed = 1,
  scenario: ScenarioId | ScenarioSpec = 'open-sea',
  config: Partial<ShipConfig> = {},
): Promise<HelmWorld> {
  return HelmWorld.create(seed, scenario, config)
}

/**
 * `quaternion * vector` in place, with the same t = 2 * cross(q.xyz, v) expansion as
 * `rotateVec3ByQuat`, so the per-tick buoy path never allocates.
 */
function rotateVec3ByQuatInPlace(v: Vec3, q: Quat): void {
  const tx = 2 * (q.y * v.z - q.z * v.y)
  const ty = 2 * (q.z * v.x - q.x * v.z)
  const tz = 2 * (q.x * v.y - q.y * v.x)
  const x = v.x + q.w * tx + (q.y * tz - q.z * ty)
  const y = v.y + q.w * ty + (q.z * tx - q.x * tz)
  const z = v.z + q.w * tz + (q.x * ty - q.y * tx)
  v.x = x
  v.y = y
  v.z = z
}
