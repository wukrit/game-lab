import { createRng, type Rng } from '@lab/core'
import { normalizedDistance } from './island-shape.ts'
import { clamp, degToRad, lengthVec3, rotateVec3ByQuat, vec3 } from './math.ts'
import { ISLAND_ROCK_RATIO } from './seabed.ts'
import type {
  AimPreview,
  BroadsideSide,
  GunneryEvent,
  GunneryEventKind,
  HullState,
  ScenarioSpec,
  ShipConfig,
  ShipPresetId,
  TargetState,
  Vec3,
} from './types.ts'
import { WaveSample } from './types.ts'
import { sampleFast, wrapTime } from './waves.ts'

/**
 * Pure broadside gunnery for helm-lab: authored gun stations, per-class battery profiles, a
 * fixed cannon-ball pool, staggered rolling broadsides, horizon-stabilized aiming and thematic
 * island target damage.
 *
 * Everything here is deterministic: the ball pool is pre-allocated, every random dispersion draw
 * comes from a seeded `createRng`, and the integrator only reads the sim clock / hull pose that
 * the Rapier tier publishes. No Three.js, no DOM, no wall clock.
 */

export const MIN_ELEVATION_DEG = 2
export const MAX_ELEVATION_DEG = 24
export const DEFAULT_ELEVATION_DEG = 7.5
export const MAX_TRAVERSE_DEG = 18
export const DRAG_K = 0.0005
export const GRAVITY = 9.81
export const MAX_BALLS = 24
export const BALL_MAX_AGE_S = 7.0
export const SUBSTEPS = 3

/** Guns per broadside: bow, midship and stern. */
export const GUN_COUNT = 3
/** Extra forgiving radius on the target capsule so fast balls never tunnel through a hull. */
export const TARGET_HIT_PAD_M = 0.45
/** How long a struck target flashes for the view tier (60 Hz ticks). */
export const TARGET_HIT_FLASH_TICKS = 18
/** Yaw deadband around the centreline before the camera yaw overrides the auto-selected side. */
export const AUTO_SIDE_DEADBAND_RAD = 0.21
/** Auto-side only looks for a target this far from the hull. */
export const AUTO_SIDE_TARGET_RANGE_M = 240
/** Points in the aim preview's drawn trajectory. */
export const PREVIEW_ARC_POINTS = 12
/** Clearance below which the HUD warns that the gunports are nearly awash. */
export const LOW_GUNPORT_CLEARANCE_M = 0.35
/** Rolling dip beyond this many metres per m/s of roll rate counts as "about to swamp". */
export const ROLL_DIP_CLEARANCE_PER_DEG_S = 0.0035

/** Beach rings, outer to rock: normalized distance from the island centre. */
export const BEACH_RINGS: readonly number[] = [1.3, 1.16, 1.05, 0.96, 0.88, 0.8]
/** Beach elevation at each ring as a fraction of `island.height` (same order as `BEACH_RINGS`). */
export const BEACH_RING_HEIGHTS: readonly number[] = [0.02, 0.06, 0.12, 0.22, 0.38, 0.55]

export type Caliber = 'light' | 'medium' | 'heavy'

/** One authored gunport in ship-local space (-Z forward, +X starboard, +Y up). */
export interface GunStation {
  x: number
  y: number
  z: number
}

export interface GunneryProfile {
  preset: ShipPresetId
  caliber: Caliber
  reloadS: number
  rippleS: number
  muzzleSpeedMs: number
  damage: number
  recoilDvMs: number
  baseSpreadDeg: number
  /** Nominal hull dimensions the authored stations were measured on. */
  nomLength: number
  nomBeam: number
  nomDraft: number
  /** Deck line the authored gunports were measured from. */
  deckY: number
}

export interface GunneryStations {
  port: readonly GunStation[]
  starboard: readonly GunStation[]
}

/** Authored port battery per class; the starboard battery is the X mirror of these. */
const PORT_STATIONS: Record<ShipPresetId, readonly GunStation[]> = {
  sloop: [
    { x: -1.616, y: 0.455, z: -2.2 },
    { x: -2.06, y: 0.455, z: -0.55 },
    { x: -1.972, y: 0.455, z: 1.1 },
  ],
  brigantine: [
    { x: -1.833, y: 0.57, z: -3.189 },
    { x: -2.538, y: 0.57, z: -0.797 },
    { x: -2.498, y: 0.57, z: 1.598 },
  ],
  galleon: [
    { x: -2.325, y: 0.793, z: -4.406 },
    { x: -3.316, y: 0.793, z: -1.102 },
    { x: -3.36, y: 0.793, z: 2.2 },
  ],
}

function mirrorStations(port: readonly GunStation[]): readonly GunStation[] {
  return port.map((station) => ({ x: -station.x, y: station.y, z: station.z }))
}

export const GUN_STATIONS: Record<ShipPresetId, GunneryStations> = {
  sloop: { port: PORT_STATIONS.sloop, starboard: mirrorStations(PORT_STATIONS.sloop) },
  brigantine: {
    port: PORT_STATIONS.brigantine,
    starboard: mirrorStations(PORT_STATIONS.brigantine),
  },
  galleon: { port: PORT_STATIONS.galleon, starboard: mirrorStations(PORT_STATIONS.galleon) },
}

export const GUN_PROFILES: Record<ShipPresetId, GunneryProfile> = {
  sloop: {
    preset: 'sloop',
    caliber: 'light',
    reloadS: 3.8,
    rippleS: 0.055,
    muzzleSpeedMs: 58,
    damage: 1,
    recoilDvMs: 0.36,
    baseSpreadDeg: 1.1,
    nomLength: 11,
    nomBeam: 3.6,
    nomDraft: 1.15,
    deckY: 0.828,
  },
  brigantine: {
    preset: 'brigantine',
    caliber: 'medium',
    reloadS: 4.8,
    rippleS: 0.065,
    muzzleSpeedMs: 62,
    damage: 1,
    recoilDvMs: 0.3,
    baseSpreadDeg: 1.3,
    nomLength: 16,
    nomBeam: 4.8,
    nomDraft: 1.45,
    deckY: 1.044,
  },
  galleon: {
    preset: 'galleon',
    caliber: 'heavy',
    reloadS: 6,
    rippleS: 0.075,
    muzzleSpeedMs: 66,
    damage: 2,
    recoilDvMs: 0.24,
    baseSpreadDeg: 1.5,
    nomLength: 22,
    nomBeam: 6.4,
    nomDraft: 1.85,
    deckY: 1.332,
  },
}

/** Per-class battery profile; an unknown preset falls back to the sloop. */
export function gunneryProfileFor(preset: string): GunneryProfile {
  if (preset === 'brigantine') return GUN_PROFILES.brigantine
  if (preset === 'galleon') return GUN_PROFILES.galleon
  return GUN_PROFILES.sloop
}

/** Authored stations for a preset; an unknown preset falls back to the sloop. */
export function gunneryStationsFor(preset: string): GunneryStations {
  if (preset === 'brigantine') return GUN_STATIONS.brigantine
  if (preset === 'galleon') return GUN_STATIONS.galleon
  return GUN_STATIONS.sloop
}

/** Deck line for the live hull, matching the camera/HUD deck convention (0.72 x draft). */
export function deckHeightFor(config: ShipConfig): number {
  return Math.max(0.55, config.hull_draft * 0.72)
}

/**
 * Maps an authored station onto the live hull: beam scales X, length scales Z, and the
 * deck/draft ratio scales Y with `oy` re-seating the deck line.
 */
export function mapGunLocalPos(station: GunStation, config: ShipConfig, out: Vec3): Vec3 {
  const profile = gunneryProfileFor(config.preset)
  const sx = config.hull_beam / profile.nomBeam
  const sz = config.hull_length / profile.nomLength
  const deck = deckHeightFor(config)
  const sy = (deck + config.hull_draft) / (profile.deckY + profile.nomDraft)
  const oy = deck - profile.deckY * sy
  out.x = station.x * sx
  out.y = station.y * sy + oy
  out.z = station.z * sz
  return out
}

/** Authored station for one broadside gun (0 = bow, 2 = stern). */
export function gunStationFor(side: BroadsideSide, gunIndex: number, preset: string): GunStation {
  const stations = gunneryStationsFor(preset)
  const list = side === -1 ? stations.port : stations.starboard
  const index = clamp(Math.trunc(gunIndex), 0, list.length - 1)
  const station = list[index] ?? list[0]
  if (!station) throw new Error(`gunnery: ${preset} has no authored gun stations`)
  return station
}

/** World position of one broadside gun for the current hull pose. */
export function gunWorldPosition(
  side: BroadsideSide,
  gunIndex: number,
  hull: HullState,
  config: ShipConfig,
  out: Vec3,
): Vec3 {
  const local = mapGunLocalPos(gunStationFor(side, gunIndex, config.preset), config, out)
  const rotated = rotateVec3ByQuat(local, hull.quat)
  out.x = hull.pos.x + rotated.x
  out.y = hull.pos.y + rotated.y
  out.z = hull.pos.z + rotated.z
  return out
}

/** Horizontal starboard unit vector (+X at rest), ignoring heel and pitch. */
export function hullRightHoriz(hull: HullState, out: Vec3): Vec3 {
  const rotated = rotateVec3ByQuat(vec3(1, 0, 0), hull.quat)
  const length = Math.hypot(rotated.x, rotated.z)
  if (length < 1e-6) {
    out.x = 1
    out.y = 0
    out.z = 0
    return out
  }
  out.x = rotated.x / length
  out.y = 0
  out.z = rotated.z / length
  return out
}

/** Rotate a horizontal vector around +Y; positive turns +X toward -Z (the bow). */
function rotateYInPlace(v: Vec3, angle: number): void {
  const cos = Math.cos(angle)
  const sin = Math.sin(angle)
  const x = v.x * cos + v.z * sin
  const z = -v.x * sin + v.z * cos
  v.x = x
  v.z = z
}

/**
 * Horizon-stabilized muzzle direction. The horizontal broadside normal is the hull's own yaw
 * (never its roll/pitch), traversed toward the bow for positive angles, then pitched up from the
 * TRUE horizon by `elevationDeg`.
 */
export function firingDirection(
  side: BroadsideSide,
  elevationDeg: number,
  traverseDeg: number,
  hull: HullState,
  out: Vec3,
): Vec3 {
  hullRightHoriz(hull, out)
  rotateYInPlace(out, side * degToRad(clamp(traverseDeg, -MAX_TRAVERSE_DEG, MAX_TRAVERSE_DEG)))
  out.x *= side
  out.z *= side
  const elevation = degToRad(clamp(elevationDeg, MIN_ELEVATION_DEG, MAX_ELEVATION_DEG))
  const cosE = Math.cos(elevation)
  out.x *= cosE
  out.y = Math.sin(elevation)
  out.z *= cosE
  return out
}

/**
 * Cheap per-side awash predicate for the HUD/bench path: a side can only be awash when it is the
 * heeled-down side (positive `heelDeg` = starboard down) and the published minimum gunport
 * clearance has already gone negative.
 */
export function sideGunportClearance(
  side: BroadsideSide,
  heelDeg: number,
  clearanceM: number,
): boolean {
  const heeledDown = side === 1 ? heelDeg >= 0 : heelDeg <= 0
  return heeledDown && clearanceM <= 0
}

function gunportHeightImpl(
  side: BroadsideSide,
  hull: HullState,
  config: ShipConfig,
  waveParams: Float64Array,
  elapsed: number,
  local: Vec3,
  sample: WaveSample,
): number {
  // The midship gunport is the battery's waterline datum.
  gunWorldPosition(side, 1, hull, config, local)
  sampleFast(waveParams, local.x, local.z, wrapTime(elapsed), sample)
  return local.y - sample.height
}

/** Exact gunport height above the local wave surface for one side (metres). */
export function sideGunportHeightAboveWater(
  side: BroadsideSide,
  hull: HullState,
  config: ShipConfig,
  waveParams: Float64Array,
  elapsed: number,
): number {
  return gunportHeightImpl(side, hull, config, waveParams, elapsed, vec3(), new WaveSample())
}

/** True when that side's midship gunport is under the local wave surface. */
export function sideAwash(
  side: BroadsideSide,
  hull: HullState,
  config: ShipConfig,
  waveParams: Float64Array,
  elapsed: number,
): boolean {
  return sideGunportHeightAboveWater(side, hull, config, waveParams, elapsed) < 0
}

export interface CannonBall {
  alive: boolean
  pos: Vec3
  prevPos: Vec3
  vel: Vec3
  side: BroadsideSide
  gunIndex: number
  age: number
  damage: number
  caliber: Caliber
}

interface PendingShot {
  active: boolean
  side: BroadsideSide
  gunIndex: number
  elevationDeg: number
  traverseDeg: number
  damage: number
  caliber: Caliber
  ageS: number
  delayS: number
}

function createCannonBall(): CannonBall {
  return {
    alive: false,
    pos: vec3(),
    prevPos: vec3(),
    vel: vec3(),
    side: 1,
    gunIndex: 0,
    age: 0,
    damage: 1,
    caliber: 'light',
  }
}

function createPendingShot(): PendingShot {
  return {
    active: false,
    side: 1,
    gunIndex: 0,
    elevationDeg: DEFAULT_ELEVATION_DEG,
    traverseDeg: 0,
    damage: 1,
    caliber: 'light',
    ageS: 0,
    delayS: 0,
  }
}

/** Closest-approach scratch for `segmentSegmentDistanceSq`: `a` is the AB parameter. */
const closestScratch = { a: 0 }

/**
 * Squared distance between segments A->B and C->D, with the parameter of the closest point on
 * A->B left in `closestScratch.a`. Ericson, *Real-Time Collision Detection*, 5.1.9.
 */
function segmentSegmentDistanceSq(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  cx: number,
  cy: number,
  cz: number,
  dx: number,
  dy: number,
  dz: number,
): number {
  const d1x = bx - ax
  const d1y = by - ay
  const d1z = bz - az
  const d2x = dx - cx
  const d2y = dy - cy
  const d2z = dz - cz
  const rx = ax - cx
  const ry = ay - cy
  const rz = az - cz
  const a = d1x * d1x + d1y * d1y + d1z * d1z
  const e = d2x * d2x + d2y * d2y + d2z * d2z
  const f = d2x * rx + d2y * ry + d2z * rz
  const eps = 1e-9
  let s: number
  let t: number
  if (a <= eps && e <= eps) {
    s = 0
    t = 0
  } else if (a <= eps) {
    s = 0
    t = clamp(f / e, 0, 1)
  } else {
    const c = d1x * rx + d1y * ry + d1z * rz
    if (e <= eps) {
      t = 0
      s = clamp(-c / a, 0, 1)
    } else {
      const b = d1x * d2x + d1y * d2y + d1z * d2z
      const denom = a * e - b * b
      s = denom !== 0 ? clamp((b * f - c * e) / denom, 0, 1) : 0
      t = (b * s + f) / e
      if (t < 0) {
        t = 0
        s = clamp(-c / a, 0, 1)
      } else if (t > 1) {
        t = 1
        s = clamp((b - c) / a, 0, 1)
      }
    }
  }
  const px = ax + d1x * s
  const py = ay + d1y * s
  const pz = az + d1z * s
  const qx = cx + d2x * t
  const qy = cy + d2y * t
  const qz = cz + d2z * t
  const ddx = px - qx
  const ddy = py - qy
  const ddz = pz - qz
  closestScratch.a = s
  return ddx * ddx + ddy * ddy + ddz * ddz
}

/** Beach elevation (metres above the waterline) for a normalized distance from an island. */
export function islandBeachHeight(island: { height: number }, u: number): number {
  const outer = BEACH_RINGS[0] ?? 1.3
  if (u >= outer) return 0
  const lastIndex = BEACH_RINGS.length - 1
  const inner = BEACH_RINGS[lastIndex] ?? 0.8
  if (u <= inner) return island.height * (BEACH_RING_HEIGHTS[lastIndex] ?? 0.55)
  for (let i = 0; i < lastIndex; i++) {
    const ringOuter = BEACH_RINGS[i] ?? outer
    const ringInner = BEACH_RINGS[i + 1] ?? inner
    if (u <= ringOuter && u >= ringInner) {
      const span = ringOuter - ringInner
      const t = span > 1e-9 ? (ringOuter - u) / span : 1
      const hOuter = BEACH_RING_HEIGHTS[i] ?? 0
      const hInner = BEACH_RING_HEIGHTS[i + 1] ?? 0
      return island.height * (hOuter + (hInner - hOuter) * t)
    }
  }
  return 0
}

/**
 * Auto-selects the broadside from the chase camera's orbit yaw.
 *
 * Sign contract (verified in `camera.ts`): the chase rig places the camera at
 * `x = sin(baseAngle + CHASE_STERN_QUARTER + orbitYaw)`, `z = cos(...)` from the hull origin.
 * With the bow along -Z, a POSITIVE orbit yaw swings the camera toward the hull's starboard (+X)
 * side, i.e. the player is watching the starboard battery. Positive yaw therefore selects
 * `+1` (starboard) and negative yaw selects `-1` (port).
 *
 * Inside the ±0.21 rad centreline deadband the yaw is ignored: the side facing the nearest alive
 * target within 240 m wins, otherwise the current side is held.
 */
export function resolveAutoSide(
  cameraOrbitYawRad: number,
  currentSide: BroadsideSide,
  hullState: HullState,
  targets: readonly TargetState[],
  manualOverride: BroadsideSide | null,
): BroadsideSide {
  if (manualOverride !== null) return manualOverride
  // In camera.ts, positive orbitYaw swings the chase camera toward the starboard beam (+X),
  // looking across the deck toward PORT (-1); negative orbitYaw sits on port looking STARBOARD (+1).
  const lookSide = -Math.sin(cameraOrbitYawRad)
  if (Math.abs(lookSide) >= Math.sin(AUTO_SIDE_DEADBAND_RAD)) {
    return lookSide > 0 ? 1 : -1
  }
  const right = hullRightHoriz(hullState, vec3())
  let best: TargetState | null = null
  let bestDistance = AUTO_SIDE_TARGET_RANGE_M
  for (const target of targets) {
    if (target.destroyed) continue
    const dx = target.spec.pos.x - hullState.pos.x
    const dz = target.spec.pos.z - hullState.pos.z
    const distance = Math.hypot(dx, dz)
    if (distance > bestDistance) continue
    bestDistance = distance
    best = target
  }
  if (!best) return currentSide
  const dx = best.spec.pos.x - hullState.pos.x
  const dz = best.spec.pos.z - hullState.pos.z
  const bearing = dx * right.x + dz * right.z
  if (Math.abs(bearing) < 1e-6) return currentSide
  return bearing > 0 ? 1 : -1
}

/** Integrates one ballistic arc (same drag/gravity as the live balls) to the water surface. */
function integratePreviewArc(
  origin: Vec3,
  dir: Vec3,
  speed: number,
  waveParams: Float64Array,
  elapsed: number,
): { landing: Vec3; rangeM: number; flightTimeS: number; arcPoints: Vec3[] } {
  const wrappedT = wrapTime(elapsed)
  const sample = new WaveSample()
  const path: Vec3[] = [vec3(origin.x, origin.y, origin.z)]
  let px = origin.x
  let py = origin.y
  let pz = origin.z
  let vx = dir.x * speed
  let vy = dir.y * speed
  let vz = dir.z * speed
  let t = 0
  const subDt = 1 / 60
  let landing = vec3(px, py, pz)
  for (let i = 0; i < 8 * 60 && t < 8; i++) {
    const prevX = px
    const prevY = py
    const prevZ = pz
    const relativeSpeed = Math.hypot(vx, vy, vz)
    vx += -DRAG_K * relativeSpeed * vx * subDt
    vy += (-DRAG_K * relativeSpeed * vy - GRAVITY) * subDt
    vz += -DRAG_K * relativeSpeed * vz * subDt
    px += vx * subDt
    py += vy * subDt
    pz += vz * subDt
    t += subDt
    sampleFast(waveParams, px, pz, wrappedT, sample)
    if (py <= sample.height) {
      const denom = prevY - py
      const f = denom > 1e-9 ? clamp((prevY - sample.height) / denom, 0, 1) : 1
      px = prevX + (px - prevX) * f
      py = prevY + (py - prevY) * f
      pz = prevZ + (pz - prevZ) * f
      sampleFast(waveParams, px, pz, wrappedT, sample)
      py = sample.height
      landing = vec3(px, py, pz)
      path.push(landing)
      t -= subDt * (1 - f)
      break
    }
    path.push(vec3(px, py, pz))
  }
  if (path.length === 1) path.push(landing)
  const arcPoints: Vec3[] = []
  const lastIndex = path.length - 1
  for (let i = 0; i < PREVIEW_ARC_POINTS; i++) {
    const index = Math.round((i * lastIndex) / (PREVIEW_ARC_POINTS - 1))
    const point = path[index] ?? landing
    arcPoints.push(vec3(point.x, point.y, point.z))
  }
  const rangeM = Math.hypot(landing.x - origin.x, landing.z - origin.z)
  return { landing, rangeM, flightTimeS: Math.max(t, 0), arcPoints }
}

/**
 * Computes the firing solution for one broadside: horizon-stabilized launch vector, integrated
 * water landing, spread band, target lock and the awash/low-clearance warnings. The ship's roll
 * never enters the launch vector.
 */
export function computeAimPreview(
  side: BroadsideSide,
  elevationDeg: number,
  traverseDeg: number,
  hull: HullState,
  config: ShipConfig,
  targets: readonly TargetState[],
  waveParams: Float64Array,
  elapsed: number,
): AimPreview {
  const profile = gunneryProfileFor(config.preset)
  const elevation = clamp(elevationDeg, MIN_ELEVATION_DEG, MAX_ELEVATION_DEG)
  const traverse = clamp(traverseDeg, -MAX_TRAVERSE_DEG, MAX_TRAVERSE_DEG)
  const origin = gunWorldPosition(side, 1, hull, config, vec3())
  const dir = firingDirection(side, elevation, traverse, hull, vec3())
  const arc = integratePreviewArc(origin, dir, profile.muzzleSpeedMs, waveParams, elapsed)
  const bandHalfWidthM = arc.rangeM * Math.tan(degToRad(profile.baseSpreadDeg))
  let lockedTargetId: string | null = null
  let best = Number.POSITIVE_INFINITY
  for (const target of targets) {
    if (target.destroyed) continue
    const dx = target.spec.pos.x - arc.landing.x
    const dz = target.spec.pos.z - arc.landing.z
    const distance = Math.hypot(dx, dz)
    if (distance > target.spec.radius + bandHalfWidthM || distance >= best) continue
    best = distance
    lockedTargetId = target.spec.id
  }
  const clearance = sideGunportHeightAboveWater(side, hull, config, waveParams, elapsed)
  return {
    side,
    origin,
    dir,
    landingPos: arc.landing,
    rangeM: arc.rangeM,
    flightTimeS: arc.flightTimeS,
    bandHalfWidthM,
    elevationDeg: elevation,
    traverseDeg: traverse,
    awash: clearance < 0,
    lowClearance: clearance < LOW_GUNPORT_CLEARANCE_M,
    lockedTargetId,
    arcPoints: arc.arcPoints,
  }
}

/**
 * Deterministic broadside battery: authored station geometry, per-side cooldowns, staggered
 * bow-to-stern ripple fire, pooled cannon balls with sub-stepped ballistics, island/water/target
 * impact resolution and thematic target damage.
 */
export class GunnerySystem {
  readonly balls: CannonBall[] = []
  targets: TargetState[] = []
  portCooldownS = 0
  starboardCooldownS = 0
  lastEvents: GunneryEvent[] = []
  lastImpactPos: Vec3 | null = null
  lastImpactTick = 0
  /** Cannon balls actually launched (three per completed broadside). */
  shotsFired = 0
  /** Balls that struck a target (impacts, not distinct targets). */
  shotsHit = 0
  /** Distinct targets struck at least once this run. */
  targetsHit = 0
  targetsDestroyed = 0
  portAwash = false
  starboardAwash = false

  private scenario: ScenarioSpec
  private seed: number
  private rng: Rng
  private reloadS = GUN_PROFILES.sloop.reloadS
  private readonly pending: PendingShot[] = []
  private readonly hitTargetIds = new Set<string>()
  private readonly targetBaseY: number[] = []
  private readonly waveSample = new WaveSample()
  private readonly localScratch: Vec3 = vec3()
  private readonly worldScratch: Vec3 = vec3()
  private readonly dirScratch: Vec3 = vec3()
  private readonly impulseScratch: Vec3 = vec3()

  constructor(scenario: ScenarioSpec, seed = 1) {
    for (let i = 0; i < MAX_BALLS; i++) this.balls.push(createCannonBall())
    for (let i = 0; i < MAX_BALLS; i++) this.pending.push(createPendingShot())
    this.scenario = scenario
    this.seed = seed
    this.rng = createRng(seed)
    this.reset(scenario, seed)
  }

  /** `0..1` reload progress for the port battery, `1` = ready. */
  get portReload(): number {
    return clamp(1 - this.portCooldownS / this.reloadS, 0, 1)
  }

  /** `0..1` reload progress for the starboard battery, `1` = ready. */
  get starboardReload(): number {
    return clamp(1 - this.starboardCooldownS / this.reloadS, 0, 1)
  }

  get activeBallCount(): number {
    let count = 0
    for (const ball of this.balls) if (ball.alive) count += 1
    return count
  }

  get pendingShotCount(): number {
    let count = 0
    for (const shot of this.pending) if (shot.active) count += 1
    return count
  }

  /** Full deterministic reset: pools, cooldowns, counters, targets and the spread RNG. */
  reset(scenario: ScenarioSpec = this.scenario, seed: number = this.seed): void {
    this.scenario = scenario
    this.seed = seed
    this.rng = createRng(seed)
    this.portCooldownS = 0
    this.starboardCooldownS = 0
    this.lastEvents.length = 0
    this.lastImpactPos = null
    this.lastImpactTick = 0
    this.shotsFired = 0
    this.shotsHit = 0
    this.targetsHit = 0
    this.targetsDestroyed = 0
    this.portAwash = false
    this.starboardAwash = false
    this.reloadS = gunneryProfileFor('sloop').reloadS
    this.hitTargetIds.clear()
    for (const ball of this.balls) {
      ball.alive = false
      ball.pos.x = 0
      ball.pos.y = 0
      ball.pos.z = 0
      ball.prevPos.x = 0
      ball.prevPos.y = 0
      ball.prevPos.z = 0
      ball.vel.x = 0
      ball.vel.y = 0
      ball.vel.z = 0
      ball.side = 1
      ball.gunIndex = 0
      ball.age = 0
      ball.damage = 1
      ball.caliber = 'light'
    }
    for (const shot of this.pending) {
      shot.active = false
      shot.ageS = 0
      shot.delayS = 0
    }
    this.targets = scenario.targets.map((spec) => ({
      spec,
      hp: spec.maxHp,
      destroyed: false,
      hitFlashTicks: 0,
      destroyedTick: 0,
    }))
    this.targetBaseY.length = 0
    for (const target of this.targets) this.targetBaseY.push(target.spec.baseY)
  }

  /** Aim solution for one broadside against the live target list. */
  computeAimPreview(
    side: BroadsideSide,
    elevationDeg: number,
    traverseDeg: number,
    hull: HullState,
    config: ShipConfig,
    waveParams: Float64Array,
    elapsed: number,
  ): AimPreview {
    return computeAimPreview(
      side,
      elevationDeg,
      traverseDeg,
      hull,
      config,
      this.targets,
      waveParams,
      elapsed,
    )
  }

  /**
   * Fires one rolling broadside (bow, midship, stern at 0 / ripple / 2*ripple).
   * Returns false and emits `'dry-fire'` when that side is reloading or its gunports are awash.
   */
  fire(
    side: BroadsideSide,
    elevationDeg: number,
    traverseDeg: number,
    hull: HullState,
    config: ShipConfig,
    waveParams: Float64Array,
    elapsed: number,
    rollRateDegS: number,
  ): boolean {
    const profile = gunneryProfileFor(config.preset)
    this.reloadS = profile.reloadS
    const cooldown = side === -1 ? this.portCooldownS : this.starboardCooldownS
    const gunPos = gunWorldPosition(side, 1, hull, config, this.worldScratch)
    const gunDir = firingDirection(
      side,
      clamp(elevationDeg, MIN_ELEVATION_DEG, MAX_ELEVATION_DEG),
      clamp(traverseDeg, -MAX_TRAVERSE_DEG, MAX_TRAVERSE_DEG),
      hull,
      this.dirScratch,
    )
    const clearance = gunportHeightImpl(
      side,
      hull,
      config,
      waveParams,
      elapsed,
      this.localScratch,
      this.waveSample,
    )
    // A side rolling toward the sea needs a little extra clearance before it may fire.
    const dipMargin = Math.max(0, side * rollRateDegS) * ROLL_DIP_CLEARANCE_PER_DEG_S
    if (cooldown > 1e-6 || clearance - dipMargin < 0) {
      this.pushEvent({
        kind: 'dry-fire',
        pos: gunPos,
        dir: gunDir,
        side,
        gunIndex: 1,
        caliber: profile.caliber,
      })
      return false
    }
    if (side === -1) this.portCooldownS = profile.reloadS
    else this.starboardCooldownS = profile.reloadS
    const elevation = clamp(elevationDeg, MIN_ELEVATION_DEG, MAX_ELEVATION_DEG)
    const traverse = clamp(traverseDeg, -MAX_TRAVERSE_DEG, MAX_TRAVERSE_DEG)
    for (let gunIndex = 0; gunIndex < GUN_COUNT; gunIndex++) {
      const slot = this.pending.find((shot) => !shot.active)
      if (!slot) break
      slot.active = true
      slot.side = side
      slot.gunIndex = gunIndex
      slot.elevationDeg = elevation
      slot.traverseDeg = traverse
      slot.damage = profile.damage
      slot.caliber = profile.caliber
      slot.ageS = 0
      slot.delayS = gunIndex * profile.rippleS
    }
    return true
  }

  /**
   * One physics tick: reload timers, flash decay, staggered shot release, sub-stepped ball
   * integration and impact resolution. `onRecoilImpulse` receives a reused lateral impulse and
   * the gun's world point; apply it to the hull immediately.
   */
  step(
    dt: number,
    tick: number,
    hull: HullState,
    config: ShipConfig,
    scenario: ScenarioSpec,
    waveParams: Float64Array,
    elapsed: number,
    rollRateDegS: number,
    onRecoilImpulse: (impulse: Vec3, worldPoint: Vec3) => void,
  ): void {
    const profile = gunneryProfileFor(config.preset)
    this.reloadS = profile.reloadS
    this.scenario = scenario
    this.lastEvents.length = 0
    this.portCooldownS = Math.max(0, this.portCooldownS - dt)
    this.starboardCooldownS = Math.max(0, this.starboardCooldownS - dt)
    for (const target of this.targets) {
      if (target.hitFlashTicks > 0) target.hitFlashTicks -= 1
    }
    const portDip = Math.max(0, -rollRateDegS) * ROLL_DIP_CLEARANCE_PER_DEG_S
    const starboardDip = Math.max(0, rollRateDegS) * ROLL_DIP_CLEARANCE_PER_DEG_S
    this.portAwash = this.gunportHeight(-1, hull, config, waveParams, elapsed) - portDip < 0
    this.starboardAwash =
      this.gunportHeight(1, hull, config, waveParams, elapsed) - starboardDip < 0

    const wrappedT = wrapTime(elapsed)
    // Floating targets share their bob height across every ball's collision test this tick.
    for (let i = 0; i < this.targets.length; i++) {
      const target = this.targets[i]
      if (!target) continue
      if (target.spec.floating) {
        sampleFast(waveParams, target.spec.pos.x, target.spec.pos.z, wrappedT, this.waveSample)
        this.targetBaseY[i] = target.spec.baseY + this.waveSample.height
      } else {
        this.targetBaseY[i] = target.spec.baseY
      }
    }

    for (const shot of this.pending) {
      if (!shot.active) continue
      shot.ageS += dt
      if (shot.ageS + 1e-9 < shot.delayS) continue
      shot.active = false
      this.spawnBall(shot, hull, config, profile, onRecoilImpulse)
    }

    const subDt = dt / SUBSTEPS
    for (const ball of this.balls) {
      if (!ball.alive) continue
      ball.age += dt
      if (ball.age >= BALL_MAX_AGE_S) {
        ball.alive = false
        continue
      }
      ball.prevPos.x = ball.pos.x
      ball.prevPos.y = ball.pos.y
      ball.prevPos.z = ball.pos.z
      for (let sub = 0; sub < SUBSTEPS && ball.alive; sub++) {
        const p0x = ball.pos.x
        const p0y = ball.pos.y
        const p0z = ball.pos.z
        const speed = lengthVec3(ball.vel)
        const drag = DRAG_K * speed
        ball.vel.x += -drag * ball.vel.x * subDt
        ball.vel.y += (-drag * ball.vel.y - GRAVITY) * subDt
        ball.vel.z += -drag * ball.vel.z * subDt
        const p1x = p0x + ball.vel.x * subDt
        const p1y = p0y + ball.vel.y * subDt
        const p1z = p0z + ball.vel.z * subDt
        ball.pos.x = p1x
        ball.pos.y = p1y
        ball.pos.z = p1z
        this.resolveBallImpact(ball, p0x, p0y, p0z, p1x, p1y, p1z, tick, waveParams, wrappedT)
      }
    }
  }

  /** Interpolated render position for one pooled ball; false when that slot is not flying. */
  getBallRenderPos(index: number, alpha: number, out: Vec3): boolean {
    const ball = this.balls[index]
    if (!ball?.alive) {
      out.x = 0
      out.y = 0
      out.z = 0
      return false
    }
    const a = clamp(alpha, 0, 1)
    out.x = ball.prevPos.x + (ball.pos.x - ball.prevPos.x) * a
    out.y = ball.prevPos.y + (ball.pos.y - ball.prevPos.y) * a
    out.z = ball.prevPos.z + (ball.pos.z - ball.prevPos.z) * a
    return true
  }

  private gunportHeight(
    side: BroadsideSide,
    hull: HullState,
    config: ShipConfig,
    waveParams: Float64Array,
    elapsed: number,
  ): number {
    return gunportHeightImpl(
      side,
      hull,
      config,
      waveParams,
      elapsed,
      this.localScratch,
      this.waveSample,
    )
  }

  private spawnBall(
    shot: PendingShot,
    hull: HullState,
    config: ShipConfig,
    profile: GunneryProfile,
    onRecoilImpulse: (impulse: Vec3, worldPoint: Vec3) => void,
  ): void {
    const ball = this.balls.find((candidate) => !candidate.alive)
    if (!ball) return
    const spread = profile.baseSpreadDeg
    // Gentle per-barrel broadside fan (bow forward, midship dead-on, stern aft) so the three
    // shots emerge visibly from their own gunports instead of clumping on top of each other,
    // while keeping the midship gun centered on the aim preview.
    const barrelFanDeg = (1 - shot.gunIndex) * 2.4
    const jitter = spread * 0.45
    const traverse = clamp(
      shot.traverseDeg + barrelFanDeg + this.rng.range(-jitter, jitter),
      -MAX_TRAVERSE_DEG,
      MAX_TRAVERSE_DEG,
    )
    const elevation = clamp(
      shot.elevationDeg + this.rng.range(-0.45 * spread, 0.45 * spread),
      MIN_ELEVATION_DEG,
      MAX_ELEVATION_DEG,
    )
    const world = gunWorldPosition(shot.side, shot.gunIndex, hull, config, this.worldScratch)
    const dir = firingDirection(shot.side, elevation, traverse, hull, this.dirScratch)
    ball.alive = true
    ball.pos.x = world.x
    ball.pos.y = world.y
    ball.pos.z = world.z
    ball.prevPos.x = world.x
    ball.prevPos.y = world.y
    ball.prevPos.z = world.z
    ball.vel.x = dir.x * profile.muzzleSpeedMs
    ball.vel.y = dir.y * profile.muzzleSpeedMs
    ball.vel.z = dir.z * profile.muzzleSpeedMs
    ball.side = shot.side
    ball.gunIndex = shot.gunIndex
    ball.age = 0
    ball.damage = shot.damage
    ball.caliber = shot.caliber
    this.shotsFired += 1
    this.pushEvent({
      kind: 'muzzle',
      pos: world,
      dir,
      side: shot.side,
      gunIndex: shot.gunIndex,
      caliber: profile.caliber,
    })
    // Lateral recoil opposite the muzzle plus a small downward muzzle kick, split across the battery.
    const horizontal = Math.hypot(dir.x, dir.z)
    const impulseMag = (config.mass * profile.recoilDvMs) / GUN_COUNT
    const nx = horizontal > 1e-6 ? dir.x / horizontal : 0
    const nz = horizontal > 1e-6 ? dir.z / horizontal : 0
    this.impulseScratch.x = -nx * impulseMag
    this.impulseScratch.y = -0.08 * impulseMag
    this.impulseScratch.z = -nz * impulseMag
    onRecoilImpulse(this.impulseScratch, world)
  }

  private resolveBallImpact(
    ball: CannonBall,
    p0x: number,
    p0y: number,
    p0z: number,
    p1x: number,
    p1y: number,
    p1z: number,
    tick: number,
    waveParams: Float64Array,
    wrappedT: number,
  ): void {
    // 1. Targets: forgiving vertical capsule (radius + pad) around each live silhouette.
    let hitTarget: TargetState | null = null
    let hitT = 1
    let bestDistance = Number.POSITIVE_INFINITY
    for (let i = 0; i < this.targets.length; i++) {
      const target = this.targets[i]
      if (!target || target.destroyed) continue
      const baseY = this.targetBaseY[i] ?? target.spec.baseY
      const cx = target.spec.pos.x
      const cz = target.spec.pos.z
      const radius = target.spec.radius + TARGET_HIT_PAD_M
      const distSq = segmentSegmentDistanceSq(
        p0x,
        p0y,
        p0z,
        p1x,
        p1y,
        p1z,
        cx,
        baseY,
        cz,
        cx,
        baseY + target.spec.height,
        cz,
      )
      if (distSq > radius * radius) continue
      if (distSq >= bestDistance) continue
      bestDistance = distSq
      hitTarget = target
      hitT = closestScratch.a
    }
    if (hitTarget) {
      const impact = vec3(
        p0x + (p1x - p0x) * hitT,
        p0y + (p1y - p0y) * hitT,
        p0z + (p1z - p0z) * hitT,
      )
      this.applyTargetHit(ball, hitTarget, impact, tick)
      return
    }

    // 2. Islands: hard rock core, then the six-ring beach apron.
    for (const island of this.scenario.islands) {
      const u = normalizedDistance(island, p1x, p1z)
      if (u > (BEACH_RINGS[0] ?? 1.3)) continue
      const rock = u <= island.radius * ISLAND_ROCK_RATIO
      const beachY = rock ? Number.POSITIVE_INFINITY : islandBeachHeight(island, u)
      if (rock || p1y <= beachY) {
        this.killBall(ball, p1x, p1y, p1z, tick)
        this.pushImpactEvent('terrain-hit', ball, p1x, p1y, p1z)
        return
      }
    }

    // 3. Open water.
    sampleFast(waveParams, p1x, p1z, wrappedT, this.waveSample)
    if (p1y <= this.waveSample.height) {
      this.killBall(ball, p1x, this.waveSample.height, p1z, tick)
      this.pushImpactEvent('water-splash', ball, p1x, this.waveSample.height, p1z)
    }
  }

  private applyTargetHit(ball: CannonBall, target: TargetState, impact: Vec3, tick: number): void {
    ball.alive = false
    const hp = Math.max(0, target.hp - ball.damage)
    target.hp = hp
    target.hitFlashTicks = TARGET_HIT_FLASH_TICKS
    this.shotsHit += 1
    if (!this.hitTargetIds.has(target.spec.id)) {
      this.hitTargetIds.add(target.spec.id)
      this.targetsHit += 1
    }
    this.recordImpact(impact, tick)
    if (hp <= 0) {
      target.destroyed = true
      target.destroyedTick = tick
      this.targetsDestroyed += 1
      this.pushEvent({
        kind: 'target-destroyed',
        pos: impact,
        dir: ball.vel,
        side: ball.side,
        gunIndex: ball.gunIndex,
        targetId: target.spec.id,
        targetLabel: target.spec.label,
        remainingHp: 0,
        maxHp: target.spec.maxHp,
        caliber: ball.caliber,
      })
      return
    }
    this.pushEvent({
      kind: 'target-hit',
      pos: impact,
      dir: ball.vel,
      side: ball.side,
      gunIndex: ball.gunIndex,
      targetId: target.spec.id,
      targetLabel: target.spec.label,
      remainingHp: hp,
      maxHp: target.spec.maxHp,
      caliber: ball.caliber,
    })
  }

  private killBall(ball: CannonBall, x: number, y: number, z: number, tick: number): void {
    ball.alive = false
    this.recordImpact(vec3(x, y, z), tick)
  }

  private recordImpact(pos: Vec3, tick: number): void {
    this.lastImpactPos = vec3(pos.x, pos.y, pos.z)
    this.lastImpactTick = tick
  }

  private pushImpactEvent(
    kind: GunneryEventKind,
    ball: CannonBall,
    x: number,
    y: number,
    z: number,
  ): void {
    this.pushEvent({
      kind,
      pos: vec3(x, y, z),
      dir: ball.vel,
      side: ball.side,
      gunIndex: ball.gunIndex,
      caliber: ball.caliber,
    })
  }

  /** Copies event vectors so the retained `lastEvents` list is never aliased by scratch. */
  private pushEvent(event: GunneryEvent): void {
    this.lastEvents.push({
      ...event,
      pos: vec3(event.pos.x, event.pos.y, event.pos.z),
      dir: vec3(event.dir.x, event.dir.y, event.dir.z),
    })
  }
}
