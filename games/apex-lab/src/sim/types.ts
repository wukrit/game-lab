export type VehiclePresetId = 'street-grip' | 'drift-coupe' | 'baja-buggy'
export type DrivingScenarioId = 'proving-ground' | 'ramp-jump' | 'bump-gauntlet' | 'skidpad-drift'
export type SurfaceType = 'asphalt' | 'wet' | 'dirt' | 'ice'
export type DriveDirection = 'FWD' | 'REV'

export interface Vec3 {
  x: number
  y: number
  z: number
}

export interface Quat {
  x: number
  y: number
  z: number
  w: number
}

/** Flat Tweakpane-friendly vehicle configuration (SI units: kg, m, N, Nm, s). */
export interface VehicleConfig {
  preset: string
  mass: number
  wheelbase: number
  trackWidth: number
  comHeight: number
  wheelRadius: number
  restLength: number
  maxTravel: number
  springFront: number
  springRear: number
  damperComp: number
  damperReb: number
  bumpEngage: number
  bumpRate: number
  arbFront: number
  arbRear: number
  muFront: number
  muRear: number
  kappaPeak: number
  alphaPeakDeg: number
  slideGrip: number
  peakTorque: number
  frontDriveShare: number
  finalDrive: number
  brakeTorqueFront: number
  brakeTorqueRear: number
  handbrakeTorque: number
  handbrakeLatGrip: number
  absEnabled: boolean
  maxSteerDeg: number
  highSpeedSteerDeg: number
  steerAssist: number
  yawAssist: number
  aeroDrag: number
  aeroDownforce: number
}

export interface DriveInput {
  /** -1 = full left, +1 = full right */
  steer: number
  /** 0..1 */
  throttle: number
  /** 0..1 */
  brake: number
  /** 0..1 */
  handbrake: number
  /** True when keyboard digital steering is active (applies turn-in/return smoothing). */
  digitalSteer?: boolean
}

export interface WheelSpec {
  readonly id: 'FL' | 'FR' | 'RL' | 'RR'
  readonly isFront: boolean
  readonly isLeft: boolean
  readonly localHardpoint: Vec3
}

export interface WheelState {
  id: 'FL' | 'FR' | 'RL' | 'RR'
  isFront: boolean
  isLeft: boolean
  grounded: boolean
  surface: SurfaceType
  suspensionLength: number
  compression: number
  compressionRatio: number
  compressionVel: number
  normalForce: number
  steerAngle: number
  spinAngle: number
  omega: number
  slipRatio: number
  slipAngle: number
  combinedSlip: number
  longForce: number
  latForce: number
  worldHardpoint: Vec3
  worldContactPoint: Vec3
  worldContactNormal: Vec3
  worldForceVec: Vec3
  absActive: boolean
}

export interface VehicleTelemetry {
  speedMs: number
  speedKmh: number
  forwardSpeedMs: number
  lateralSpeedMs: number
  rpm: number
  gear: number
  direction: DriveDirection
  shifting: boolean
  driftAngleDeg: number
  gLong: number
  gLat: number
  airborne: boolean
  groundedWheels: number
  steerAngleDeg: number
  throttleOut: number
  brakeOut: number
  handbrakeOut: number
  reversingLights: boolean
  brakeLights: boolean
  landingImpact: number
  maxSlip: number
}

export interface ChassisTransform {
  pos: Vec3
  quat: Quat
  vel: Vec3
  angVel: Vec3
}

export interface VehicleSnapshot {
  seed: number
  scenario: DrivingScenarioId
  preset: string
  tick: number
  elapsed: number
  prevChassis: ChassisTransform
  chassis: ChassisTransform
  wheels: readonly WheelState[]
  telemetry: VehicleTelemetry
}

export interface StaticBoxProp {
  kind: 'ramp' | 'bump' | 'table' | 'bank' | 'barrier' | 'pillar'
  pos: Vec3
  rot: Vec3
  halfExtents: Vec3
  color: string
  surface?: SurfaceType
}

export interface SurfacePatch {
  surface: SurfaceType
  minX: number
  maxX: number
  minZ: number
  maxZ: number
  mu: number
  rollingDrag: number
  color: string
}

export interface SlalomCone {
  x: number
  z: number
}

export interface ScenarioSpec {
  id: DrivingScenarioId
  spawnPos: Vec3
  spawnYaw: number
  initialSpeedMs: number
  groundHalfX: number
  groundHalfZ: number
  boxes: readonly StaticBoxProp[]
  surfaces: readonly SurfacePatch[]
  cones: readonly SlalomCone[]
}
