import { clamp, clampInt, identityQuat, vec3, vec4 } from './math.ts'

export const MS_TO_KNOTS = 1.9438444924

export interface Vec2 {
  x: number
  y: number
}

export interface Vec3 {
  x: number
  y: number
  z: number
}

export interface Vec4 {
  x: number
  y: number
  z: number
  w: number
}

export interface Quat {
  x: number
  y: number
  z: number
  w: number
}

export interface Color {
  r: number
  g: number
  b: number
  a: number
}

export function color(r: number, g: number, b: number, a = 1): Color {
  return { r, g, b, a }
}

export type ShipPresetId = 'sloop' | 'brigantine' | 'galleon'

export type ScenarioId = 'open-sea' | 'upwind-tack' | 'squall-waves' | 'cove-lee' | 'sandbar'

/** Which battery is being worked: `-1` is the port side (-X), `+1` the starboard side (+X). */
export type BroadsideSide = -1 | 1

/** Thematic island target silhouettes the gun crews can range on. */
export type TargetKind = 'barge' | 'hulk' | 'kegs' | 'watch-nest' | 'fort-battery'

/** Authored, immutable description of one gunnery target (part of a `ScenarioSpec`). */
export interface TargetSpec {
  id: string
  label: string
  kind: TargetKind
  pos: Vec3
  /** Metres above the waterline for a floating target, above the ground for a beached one. */
  baseY: number
  yaw: number
  radius: number
  height: number
  maxHp: number
  floating: boolean
}

/** Live hit-point state for one target; `spec` is shared with the scenario, never copied. */
export interface TargetState {
  spec: TargetSpec
  hp: number
  destroyed: boolean
  hitFlashTicks: number
  destroyedTick: number
}

export type GunneryEventKind =
  | 'muzzle'
  | 'water-splash'
  | 'terrain-hit'
  | 'target-hit'
  | 'target-destroyed'
  | 'dry-fire'

/** One frame-sized gunnery notification for the view / audio / HUD tiers. */
export interface GunneryEvent {
  kind: GunneryEventKind
  pos: Vec3
  dir: Vec3
  side: BroadsideSide
  gunIndex: number
  targetId?: string
  targetLabel?: string
  remainingHp?: number
  maxHp?: number
  caliber: 'light' | 'medium' | 'heavy'
}

/** Horizon-stabilized firing solution for one broadside (no ship roll in the launch vector). */
export interface AimPreview {
  side: BroadsideSide
  origin: Vec3
  dir: Vec3
  landingPos: Vec3
  rangeM: number
  flightTimeS: number
  bandHalfWidthM: number
  elevationDeg: number
  traverseDeg: number
  awash: boolean
  lowClearance: boolean
  lockedTargetId: string | null
  arcPoints: readonly Vec3[]
}

/**
 * Flat, Tweakpane-friendly ship configuration. The 51 field names, order and snake_case spelling
 * match `tuning_data.gd` and `presets/*.tres` 1:1.
 */
export interface ShipConfig {
  preset: string
  mass: number
  hull_length: number
  hull_beam: number
  hull_draft: number
  rest_depth: number
  mast_count: number
  inertia_x: number
  inertia_y: number
  inertia_z: number
  buoyancy_damping: number
  righting_stiffness: number
  gm_roll: number
  pitch_damping: number
  roll_damping: number
  yaw_damping: number
  surge_drag_lin: number
  surge_drag_quad: number
  wave_drag_coeff: number
  keel_lat_area: number
  keel_cl_slope: number
  keel_ar_eff: number
  clr_forward_frac: number
  rudder_max_deg: number
  rudder_rate_deg: number
  rudder_area: number
  min_steer_flow: number
  sail_area: number
  sail_ce_height: number
  sail_ce_z: number
  sail_trim_max_deg: number
  polar_peak_awa_deg: number
  polar_peak_drive: number
  polar_run_factor: number
  no_go_deg: number
  hoist_rate: number
  trim_rate_deg: number
  anchor_stiffness: number
  anchor_damping: number
  anchor_drag: number
  anchor_hold_factor: number
  wind_speed_override: number
  sea_state_override: number
  travel_speed_scale: number
  row_thrust: number
  row_speed_ms: number
  row_sprint_mult: number
  row_stamina_drain: number
  row_stamina_regen: number
  row_pivot_torque: number
  row_pivot_speed_ms: number
}

export const SHIP_CONFIG_KEYS = [
  'preset',
  'mass',
  'hull_length',
  'hull_beam',
  'hull_draft',
  'rest_depth',
  'mast_count',
  'inertia_x',
  'inertia_y',
  'inertia_z',
  'buoyancy_damping',
  'righting_stiffness',
  'gm_roll',
  'pitch_damping',
  'roll_damping',
  'yaw_damping',
  'surge_drag_lin',
  'surge_drag_quad',
  'wave_drag_coeff',
  'keel_lat_area',
  'keel_cl_slope',
  'keel_ar_eff',
  'clr_forward_frac',
  'rudder_max_deg',
  'rudder_rate_deg',
  'rudder_area',
  'min_steer_flow',
  'sail_area',
  'sail_ce_height',
  'sail_ce_z',
  'sail_trim_max_deg',
  'polar_peak_awa_deg',
  'polar_peak_drive',
  'polar_run_factor',
  'no_go_deg',
  'hoist_rate',
  'trim_rate_deg',
  'anchor_stiffness',
  'anchor_damping',
  'anchor_drag',
  'anchor_hold_factor',
  'wind_speed_override',
  'sea_state_override',
  'travel_speed_scale',
  'row_thrust',
  'row_speed_ms',
  'row_sprint_mult',
  'row_stamina_drain',
  'row_stamina_regen',
  'row_pivot_torque',
  'row_pivot_speed_ms',
] as const

export type ShipConfigKey = (typeof SHIP_CONFIG_KEYS)[number]

/** Defaults exactly mirror `Types.ShipConfig` (the Corsair Sloop). */
export function createShipConfig(): ShipConfig {
  return {
    preset: 'sloop',
    mass: 4200,
    hull_length: 11,
    hull_beam: 3.6,
    hull_draft: 1.15,
    rest_depth: 0.58,
    mast_count: 1,
    inertia_x: 84000,
    inertia_y: 104000,
    inertia_z: 17500,
    buoyancy_damping: 3200,
    righting_stiffness: 14000,
    gm_roll: 1,
    pitch_damping: 12500,
    roll_damping: 16000,
    yaw_damping: 24000,
    surge_drag_lin: 65,
    surge_drag_quad: 22,
    wave_drag_coeff: 0.18,
    keel_lat_area: 4,
    keel_cl_slope: 0.25,
    keel_ar_eff: 0.5,
    clr_forward_frac: 0.06,
    rudder_max_deg: 32,
    rudder_rate_deg: 85,
    rudder_area: 0.28,
    min_steer_flow: 2.5,
    sail_area: 64,
    sail_ce_height: 3.8,
    sail_ce_z: 0.55,
    sail_trim_max_deg: 80,
    polar_peak_awa_deg: 110,
    polar_peak_drive: 1.65,
    polar_run_factor: 0.92,
    no_go_deg: 38,
    hoist_rate: 1.1,
    trim_rate_deg: 65,
    anchor_stiffness: 2400,
    anchor_damping: 1200,
    anchor_drag: 1800,
    anchor_hold_factor: 0.45,
    wind_speed_override: -1,
    sea_state_override: -1,
    travel_speed_scale: 1.8,
    row_thrust: 2400,
    row_speed_ms: 2.25,
    row_sprint_mult: 1.8,
    row_stamina_drain: 0.16,
    row_stamina_regen: 0.06,
    row_pivot_torque: 6000,
    row_pivot_speed_ms: 2.5,
  }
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

function readString(source: Record<string, unknown>, key: string, fallback: string): string {
  const value = source[key]
  return value === undefined ? fallback : String(value)
}

function hasKey(source: Record<string, unknown>, key: string): boolean {
  return Object.hasOwn(source, key)
}

/** Port of `ShipConfig.apply_dict`: fills the config from a dict, clamping every field. */
export function applyConfigDict(config: ShipConfig, source: object): void {
  const d = source as Record<string, unknown>
  config.preset = readString(d, 'preset', config.preset)
  config.mass = Math.max(500, readNumber(d, 'mass', config.mass))
  config.hull_length = Math.max(4, readNumber(d, 'hull_length', config.hull_length))
  config.hull_beam = Math.max(1.5, readNumber(d, 'hull_beam', config.hull_beam))
  config.hull_draft = Math.max(0.4, readNumber(d, 'hull_draft', config.hull_draft))
  config.rest_depth = clamp(
    readNumber(d, 'rest_depth', config.rest_depth),
    0.15,
    config.hull_draft * 0.95,
  )
  config.mast_count = clampInt(readInt(d, 'mast_count', config.mast_count), 1, 3)
  config.inertia_x = Math.max(1000, readNumber(d, 'inertia_x', config.inertia_x))
  config.inertia_y = Math.max(1000, readNumber(d, 'inertia_y', config.inertia_y))
  config.inertia_z = Math.max(1000, readNumber(d, 'inertia_z', config.inertia_z))
  config.buoyancy_damping = Math.max(0, readNumber(d, 'buoyancy_damping', config.buoyancy_damping))
  config.righting_stiffness = Math.max(
    0,
    readNumber(d, 'righting_stiffness', config.righting_stiffness),
  )
  config.gm_roll = clamp(readNumber(d, 'gm_roll', config.gm_roll), 0.2, 5)
  config.pitch_damping = Math.max(0, readNumber(d, 'pitch_damping', config.pitch_damping))
  config.roll_damping = Math.max(0, readNumber(d, 'roll_damping', config.roll_damping))
  config.yaw_damping = Math.max(0, readNumber(d, 'yaw_damping', config.yaw_damping))
  config.surge_drag_lin = Math.max(0, readNumber(d, 'surge_drag_lin', config.surge_drag_lin))
  config.surge_drag_quad = Math.max(0, readNumber(d, 'surge_drag_quad', config.surge_drag_quad))
  config.wave_drag_coeff = clamp(readNumber(d, 'wave_drag_coeff', config.wave_drag_coeff), 0, 8)
  config.keel_lat_area = Math.max(0.5, readNumber(d, 'keel_lat_area', config.keel_lat_area))
  config.keel_cl_slope = clamp(readNumber(d, 'keel_cl_slope', config.keel_cl_slope), 0.05, 1.2)
  config.keel_ar_eff = clamp(readNumber(d, 'keel_ar_eff', config.keel_ar_eff), 0.2, 3)
  config.clr_forward_frac = clamp(
    readNumber(d, 'clr_forward_frac', config.clr_forward_frac),
    0,
    0.35,
  )
  config.rudder_max_deg = clamp(readNumber(d, 'rudder_max_deg', config.rudder_max_deg), 10, 55)
  config.rudder_rate_deg = clamp(readNumber(d, 'rudder_rate_deg', config.rudder_rate_deg), 15, 180)
  config.rudder_area = Math.max(0.05, readNumber(d, 'rudder_area', config.rudder_area))
  config.min_steer_flow = clamp(readNumber(d, 'min_steer_flow', config.min_steer_flow), 0, 6)
  config.sail_area = Math.max(5, readNumber(d, 'sail_area', config.sail_area))
  config.sail_ce_height = Math.max(0.5, readNumber(d, 'sail_ce_height', config.sail_ce_height))
  config.sail_ce_z = readNumber(d, 'sail_ce_z', config.sail_ce_z)
  config.sail_trim_max_deg = clamp(
    readNumber(d, 'sail_trim_max_deg', config.sail_trim_max_deg),
    20,
    88,
  )
  config.polar_peak_awa_deg = clamp(
    readNumber(d, 'polar_peak_awa_deg', config.polar_peak_awa_deg),
    70,
    160,
  )
  config.polar_peak_drive = clamp(
    readNumber(d, 'polar_peak_drive', config.polar_peak_drive),
    0.4,
    2.5,
  )
  config.polar_run_factor = clamp(
    readNumber(d, 'polar_run_factor', config.polar_run_factor),
    0.2,
    1.2,
  )
  config.no_go_deg = clamp(readNumber(d, 'no_go_deg', config.no_go_deg), 25, 70)
  config.hoist_rate = clamp(readNumber(d, 'hoist_rate', config.hoist_rate), 0.1, 3)
  config.trim_rate_deg = clamp(readNumber(d, 'trim_rate_deg', config.trim_rate_deg), 15, 180)
  config.anchor_stiffness = Math.max(0, readNumber(d, 'anchor_stiffness', config.anchor_stiffness))
  config.anchor_damping = Math.max(0, readNumber(d, 'anchor_damping', config.anchor_damping))
  config.anchor_drag = Math.max(0, readNumber(d, 'anchor_drag', config.anchor_drag))
  config.anchor_hold_factor = clamp(
    readNumber(d, 'anchor_hold_factor', config.anchor_hold_factor),
    0.05,
    5,
  )
  config.wind_speed_override = readNumber(d, 'wind_speed_override', config.wind_speed_override)
  config.sea_state_override = readNumber(d, 'sea_state_override', config.sea_state_override)
  config.travel_speed_scale = clamp(
    readNumber(d, 'travel_speed_scale', config.travel_speed_scale),
    0.5,
    3,
  )
  config.row_thrust = Math.max(0, readNumber(d, 'row_thrust', config.row_thrust))
  config.row_speed_ms = clamp(readNumber(d, 'row_speed_ms', config.row_speed_ms), 0.2, 4)
  config.row_sprint_mult = clamp(readNumber(d, 'row_sprint_mult', config.row_sprint_mult), 1, 3)
  config.row_stamina_drain = clamp(
    readNumber(d, 'row_stamina_drain', config.row_stamina_drain),
    0.01,
    1,
  )
  config.row_stamina_regen = clamp(
    readNumber(d, 'row_stamina_regen', config.row_stamina_regen),
    0.005,
    0.5,
  )
  config.row_pivot_torque = Math.max(0, readNumber(d, 'row_pivot_torque', config.row_pivot_torque))
  config.row_pivot_speed_ms = clamp(
    readNumber(d, 'row_pivot_speed_ms', config.row_pivot_speed_ms),
    0.5,
    6,
  )
}

/** Port of `ShipConfig.to_dict`: the 51 fields in contract order. */
export function shipConfigToDict(config: ShipConfig): ShipConfig {
  return {
    preset: config.preset,
    mass: config.mass,
    hull_length: config.hull_length,
    hull_beam: config.hull_beam,
    hull_draft: config.hull_draft,
    rest_depth: config.rest_depth,
    mast_count: config.mast_count,
    inertia_x: config.inertia_x,
    inertia_y: config.inertia_y,
    inertia_z: config.inertia_z,
    buoyancy_damping: config.buoyancy_damping,
    righting_stiffness: config.righting_stiffness,
    gm_roll: config.gm_roll,
    pitch_damping: config.pitch_damping,
    roll_damping: config.roll_damping,
    yaw_damping: config.yaw_damping,
    surge_drag_lin: config.surge_drag_lin,
    surge_drag_quad: config.surge_drag_quad,
    wave_drag_coeff: config.wave_drag_coeff,
    keel_lat_area: config.keel_lat_area,
    keel_cl_slope: config.keel_cl_slope,
    keel_ar_eff: config.keel_ar_eff,
    clr_forward_frac: config.clr_forward_frac,
    rudder_max_deg: config.rudder_max_deg,
    rudder_rate_deg: config.rudder_rate_deg,
    rudder_area: config.rudder_area,
    min_steer_flow: config.min_steer_flow,
    sail_area: config.sail_area,
    sail_ce_height: config.sail_ce_height,
    sail_ce_z: config.sail_ce_z,
    sail_trim_max_deg: config.sail_trim_max_deg,
    polar_peak_awa_deg: config.polar_peak_awa_deg,
    polar_peak_drive: config.polar_peak_drive,
    polar_run_factor: config.polar_run_factor,
    no_go_deg: config.no_go_deg,
    hoist_rate: config.hoist_rate,
    trim_rate_deg: config.trim_rate_deg,
    anchor_stiffness: config.anchor_stiffness,
    anchor_damping: config.anchor_damping,
    anchor_drag: config.anchor_drag,
    anchor_hold_factor: config.anchor_hold_factor,
    wind_speed_override: config.wind_speed_override,
    sea_state_override: config.sea_state_override,
    travel_speed_scale: config.travel_speed_scale,
    row_thrust: config.row_thrust,
    row_speed_ms: config.row_speed_ms,
    row_sprint_mult: config.row_sprint_mult,
    row_stamina_drain: config.row_stamina_drain,
    row_stamina_regen: config.row_stamina_regen,
    row_pivot_torque: config.row_pivot_torque,
    row_pivot_speed_ms: config.row_pivot_speed_ms,
  }
}

export function cloneShipConfig(config: ShipConfig): ShipConfig {
  return shipConfigToDict(config)
}

/** Held control values for one simulation tick (never toggles). */
export class HelmInput {
  /** -1.0 port (left), +1.0 starboard (right). */
  helm = 0
  /** -1.0 reef, +1.0 raise sails. */
  hoistAxis = 0
  /** Optional direct 0..1 target when >= 0.0 (used by bridge/bench). */
  hoistTarget = -1
  /** -1.0 trim yards port, +1.0 trim yards starboard. */
  trimAxis = 0
  autoTrim = true
  anchor = false
  /** Astern command: true while the helmsman backs the yards (reverse drive). */
  back = false
  /** Rowing effort: 0 = OFF, 1 = STEADY cruise, 2 = HARD sprint pull. */
  rowEffort = 0

  setValues(
    helm: number,
    hoistAxis: number,
    hoistTarget: number,
    trimAxis: number,
    autoTrim: boolean,
    anchor: boolean,
    back = false,
    rowEffort = 0,
  ): void {
    this.helm = clamp(helm, -1, 1)
    this.hoistAxis = clamp(hoistAxis, -1, 1)
    this.hoistTarget = hoistTarget >= 0 ? clamp(hoistTarget, 0, 1) : -1
    this.trimAxis = clamp(trimAxis, -1, 1)
    this.autoTrim = autoTrim
    this.anchor = anchor
    this.back = back
    this.rowEffort = clampInt(rowEffort, 0, 2)
  }

  applyDict(source: object): void {
    const d = source as Record<string, unknown>
    const helm = readNumber(d, 'helm', readNumber(d, 'steer', 0))
    const hoistAxis = readNumber(d, 'hoist_axis', readNumber(d, 'throttle', 0))
    const hoistTarget = hasKey(d, 'hoist') ? readNumber(d, 'hoist', -1) : -1
    const trimAxis = readNumber(d, 'trim_axis', 0)
    const autoTrim = hasKey(d, 'auto_trim')
      ? readBool(d, 'auto_trim', true)
      : Math.abs(trimAxis) < 0.01
    const anchor = hasKey(d, 'anchor')
      ? readBool(d, 'anchor', false)
      : readNumber(d, 'handbrake', 0) > 0.5
    const back = readBool(d, 'back', false)
    const rowEffort = readInt(d, 'row_effort', readInt(d, 'row', 0))
    this.setValues(helm, hoistAxis, hoistTarget, trimAxis, autoTrim, anchor, back, rowEffort)
  }
}

export class HullState {
  pos: Vec3 = vec3()
  quat: Quat = identityQuat()
  vel: Vec3 = vec3()
  angVel: Vec3 = vec3()
  isSleeping = false

  copyFrom(other: HullState): void {
    this.pos.x = other.pos.x
    this.pos.y = other.pos.y
    this.pos.z = other.pos.z
    this.quat.x = other.quat.x
    this.quat.y = other.quat.y
    this.quat.z = other.quat.z
    this.quat.w = other.quat.w
    this.vel.x = other.vel.x
    this.vel.y = other.vel.y
    this.vel.z = other.vel.z
    this.angVel.x = other.angVel.x
    this.angVel.y = other.angVel.y
    this.angVel.z = other.angVel.z
    this.isSleeping = other.isSleeping
  }
}

export class WaveSample {
  height = 0
  normal: Vec3 = vec3(0, 1, 0)
  velocity: Vec3 = vec3()

  clear(): void {
    this.height = 0
    this.normal.x = 0
    this.normal.y = 1
    this.normal.z = 0
    this.velocity.x = 0
    this.velocity.y = 0
    this.velocity.z = 0
  }
}

export class ProbeState {
  localPos: Vec3 = vec3()
  weight = 0.125
  isBow = false
  worldPos: Vec3 = vec3()
  waterHeight = 0
  submergedDepth = 0
  force: Vec3 = vec3()
}

export class IslandSpec {
  id = ''
  pos: Vec3 = vec3()
  /** Nominal coastline radius; `island-shape.ts` bends it by `lobeAmp` / `lobePhase`. */
  radius = 14
  height = 18
  color: Color = color(0.32, 0.34, 0.36, 1)
  /** "stack", "crag", "isle" or "cay". */
  kind = 'stack'
  shapeSeed = 0
  shoalMargin = 22
  lobeAmp: Vec4 = vec4()
  lobePhase: Vec4 = vec4()
}

export class LandmarkSpec {
  id = ''
  kind = 'lighthouse'
  pos: Vec3 = vec3()
  yaw = 0
  size: Vec3 = vec3(1, 1, 1)
  solid = false
}

export class ShoalSpec {
  id = ''
  pos: Vec3 = vec3()
  radius = 20
  outerRadius = 42
  crestDepth = 1.25
  isReef = false
}

export class BuoySpec {
  id = ''
  pos: Vec3 = vec3()
  kind = 'slalom'
  color: Color = color(0.95, 0.42, 0.12, 1)
}

export class HulkSpec {
  id = 'target-hulk'
  pos: Vec3 = vec3(52, 0, -78)
  yaw = 0.45
  length = 15
  beam = 4.6
}

export class ScenarioSpec {
  id: ScenarioId = 'open-sea'
  spawnPos: Vec3 = vec3()
  spawnYaw = 0
  initialSpeedMs = 0
  initialHoist = 0
  /** Compass bearing in degrees that the true wind blows TOWARD (0 = -Z North, 90 = +X East). */
  windToDeg = 105
  windSpeedMs = 7.8
  seaState = 1
  /** Compass bearing the background current flows TOWARD (same convention as `windToDeg`). */
  currentToDeg = 90
  currentSpeedMs = 0
  arenaRadius = 800
  islands: IslandSpec[] = []
  landmarks: LandmarkSpec[] = []
  shoals: ShoalSpec[] = []
  buoys: BuoySpec[] = []
  hulk: HulkSpec = new HulkSpec()
  targets: TargetSpec[] = []
}

/**
 * Reused per-tick output. Point impulse slots are pre-allocated so a steady tick allocates no
 * new vectors; `reset()` only rewinds the count and zeroes the central/torque accumulators.
 */
export class StepOutput {
  readonly pointImpulses: Vec3[] = []
  readonly pointOffsets: Vec3[] = []
  pointCount = 0
  centralImpulse: Vec3 = vec3()
  torqueImpulse: Vec3 = vec3()

  constructor(capacity = 16) {
    for (let i = 0; i < capacity; i++) {
      this.pointImpulses.push(vec3())
      this.pointOffsets.push(vec3())
    }
  }

  reset(): void {
    this.pointCount = 0
    this.centralImpulse.x = 0
    this.centralImpulse.y = 0
    this.centralImpulse.z = 0
    this.torqueImpulse.x = 0
    this.torqueImpulse.y = 0
    this.torqueImpulse.z = 0
  }

  addPointImpulse(impulse: Vec3, globalOffset: Vec3): void {
    const index = this.pointCount
    const slotImpulse = this.pointImpulses[index]
    const slotOffset = this.pointOffsets[index]
    if (slotImpulse && slotOffset) {
      slotImpulse.x = impulse.x
      slotImpulse.y = impulse.y
      slotImpulse.z = impulse.z
      slotOffset.x = globalOffset.x
      slotOffset.y = globalOffset.y
      slotOffset.z = globalOffset.z
    } else {
      this.pointImpulses.push({ x: impulse.x, y: impulse.y, z: impulse.z })
      this.pointOffsets.push({ x: globalOffset.x, y: globalOffset.y, z: globalOffset.z })
    }
    this.pointCount += 1
  }
}

export class Telemetry {
  speedMs = 0
  speedKnots = 0
  /** Speed through the water (knots): SOG after the current is subtracted. */
  stwKnots = 0
  headingDeg = 0
  heelDeg = 0
  rollRateDegS = 0
  pitchDeg = 0
  leewayDeg = 0
  /** Horizontal vector pointing WHERE THE WIND BLOWS TOWARD. */
  trueWindTo: Vec3 = vec3(1, 0, 0)
  apparentWindTo: Vec3 = vec3(1, 0, 0)
  trueWindSpeedKnots = 0
  apparentWindSpeedKnots = 0
  /** Signed angle in degrees from bow (-Z) to where the wind comes FROM. */
  trueWindRelDeg = 0
  apparentWindRelDeg = 0
  windShadowFactor = 1
  sailHoist = 0
  yardAngleRad = 0
  optimalYardAngleRad = 0
  sailEfficiency = 0
  sailBillow = 0
  sailLuff = 0
  pointOfSail = 'FURLED'
  rudderAngleRad = 0
  autoTrim = true
  anchorDown = false
  anchorWorldPos: Vec3 = vec3()
  anchorTension = 0
  submergedFraction = 0
  bowSlamImpact = 0
  seaState = 1
  sailForceWorld: Vec3 = vec3()
  sailCeWorld: Vec3 = vec3()
  keelForceWorld: Vec3 = vec3()
  rudderForceWorld: Vec3 = vec3()
  rudderWorld: Vec3 = vec3()
  maxSpeedKnots = 0
  maxHeelDeg = 0
  bowSlamCount = 0
  gmEffective = 0
  gunportClearance = 0
  ukc = 20
  aground = false
  sailBacked = false
  reefStage = 'FULL'
  clrWorld: Vec3 = vec3()
  anchorDragging = false
  rowEffort = 0
  rowStamina = 1
  rowWinded = false
  rowStrokePhase = 0
  rowStrokePulse = false
  rowSailDragPenalty = 0
  rowForceWorld: Vec3 = vec3()
  /** Distinct targets struck at least once this run. */
  targetsHit = 0
  /** Targets reduced to zero hit points this run. */
  targetsDestroyed = 0
  targetsTotal = 0
  /** `0..1` reload progress for the port battery, `1` = ready to fire. */
  portReload = 0
  /** `0..1` reload progress for the starboard battery, `1` = ready to fire. */
  starboardReload = 0
  portAwash = false
  starboardAwash = false
}
