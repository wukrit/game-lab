import { clamp } from './math.ts'
import type { DriveDirection, DriveInput, VehicleConfig, WheelState } from './types.ts'

export const GEAR_RATIOS = [3.55, 2.22, 1.56, 1.18, 0.94, 0.78] as const
const REVERSE_RATIO = 3.2
const IDLE_RPM = 950
const REDLINE_RPM = 7200
const UPSHIFT_RPM = 6450
const DOWNSHIFT_RPM = 2550
const DOWNSHIFT_MAX_RPM = 5200
const SHIFT_DURATION = 0.16
const SHIFT_COOLDOWN = 0.52
const REVERSE_DWELL = 0.18
const MAX_REVERSE_SPEED = 9.5

export interface DrivetrainState {
  rpm: number
  gear: number
  direction: DriveDirection
  shiftTimer: number
  sinceShift: number
  reverseDwell: number
  forwardDwell: number
  smoothedThrottle: number
  absFilter: [number, number, number, number]
}

export interface DrivetrainStepResult {
  wheelDriveTorque: [number, number, number, number]
  wheelBrakeTorque: [number, number, number, number]
  throttleOut: number
  brakeOut: number
  handbrakeOut: number
  shifting: boolean
}

export function createDrivetrainState(): DrivetrainState {
  return {
    rpm: IDLE_RPM,
    gear: 1,
    direction: 'FWD',
    shiftTimer: 0,
    sinceShift: 1,
    reverseDwell: 0,
    forwardDwell: 0,
    smoothedThrottle: 0,
    absFilter: [1, 1, 1, 1],
  }
}

/** Normalized torque curve (0.58 at idle, peaking 1.0 around 4800 RPM, tapering near redline). */
function normalizedEngineTorque(rpm: number): number {
  const t = clamp((rpm - IDLE_RPM) / (REDLINE_RPM - IDLE_RPM), 0, 1)
  if (t < 0.62) {
    return 0.62 + 0.38 * Math.sin((t / 0.62) * (Math.PI * 0.5))
  }
  const over = (t - 0.62) / 0.38
  return Math.max(0.55, 1.0 - 0.38 * over * over)
}

export function stepDrivetrain(
  state: DrivetrainState,
  input: DriveInput,
  forwardSpeedMs: number,
  wheels: readonly WheelState[],
  config: VehicleConfig,
  dt: number,
): DrivetrainStepResult {
  // 1. Brake-to-stop -> Reverse dwell state machine
  if (state.direction === 'FWD') {
    if (input.brake > 0.12 && forwardSpeedMs < 0.45 && input.throttle < 0.1) {
      state.reverseDwell += dt
      if (state.reverseDwell >= REVERSE_DWELL) {
        state.direction = 'REV'
        state.reverseDwell = 0
        state.gear = 1
      }
    } else {
      state.reverseDwell = 0
    }
  } else {
    if (input.throttle > 0.12 && forwardSpeedMs > -0.45) {
      state.forwardDwell += dt
      if (state.forwardDwell >= REVERSE_DWELL) {
        state.direction = 'FWD'
        state.forwardDwell = 0
        state.gear = 1
      }
    } else {
      state.forwardDwell = 0
    }
  }

  // Remap controls cleanly when in REV
  const rawThrottle = state.direction === 'FWD' ? input.throttle : input.brake
  const rawBrake = state.direction === 'FWD' ? input.brake : input.throttle
  const handbrake = clamp(input.handbrake, 0, 1)

  // Slight throttle-response lag (55 ms) for weighty driveline feel
  const throttleAlpha = 1 - Math.exp(-dt / 0.055)
  state.smoothedThrottle += (clamp(rawThrottle, 0, 1) - state.smoothedThrottle) * throttleAlpha

  // 2. Compute engine RPM from driven wheels
  const rearOmega = (Math.abs(wheels[2]?.omega ?? 0) + Math.abs(wheels[3]?.omega ?? 0)) * 0.5
  const frontOmega = (Math.abs(wheels[0]?.omega ?? 0) + Math.abs(wheels[1]?.omega ?? 0)) * 0.5
  const drivenOmega = frontOmega * config.frontDriveShare + rearOmega * (1 - config.frontDriveShare)

  const currentGearRatio =
    state.direction === 'REV' ? REVERSE_RATIO : (GEAR_RATIOS[state.gear - 1] ?? 1)
  const wheelRpm = (drivenOmega * 60) / (Math.PI * 2)
  const targetRpm = clamp(
    Math.max(
      IDLE_RPM + state.smoothedThrottle * 900,
      wheelRpm * currentGearRatio * config.finalDrive,
    ),
    IDLE_RPM,
    REDLINE_RPM,
  )
  state.rpm += (targetRpm - state.rpm) * (1 - Math.exp(-dt / 0.09))

  // 3. Automatic gearbox with hysteresis & shift cut
  state.sinceShift += dt
  if (state.shiftTimer > 0) {
    state.shiftTimer = Math.max(0, state.shiftTimer - dt)
  }

  if (state.direction === 'FWD' && state.shiftTimer <= 0 && state.sinceShift >= SHIFT_COOLDOWN) {
    if (
      state.rpm > UPSHIFT_RPM &&
      state.smoothedThrottle > 0.2 &&
      state.gear < GEAR_RATIOS.length &&
      forwardSpeedMs > 3
    ) {
      state.gear += 1
      state.shiftTimer = SHIFT_DURATION
      state.sinceShift = 0
    } else if (state.gear > 1 && state.rpm < DOWNSHIFT_RPM) {
      const lowerRatio = GEAR_RATIOS[state.gear - 2] ?? currentGearRatio
      const predictedRpm = state.rpm * (lowerRatio / currentGearRatio)
      if (predictedRpm < DOWNSHIFT_MAX_RPM) {
        state.gear -= 1
        state.shiftTimer = SHIFT_DURATION * 0.75
        state.sinceShift = 0
      }
    } else if (
      state.gear > 1 &&
      state.smoothedThrottle > 0.9 &&
      state.rpm < 3100 &&
      forwardSpeedMs > 5
    ) {
      // Kickdown
      const lowerRatio = GEAR_RATIOS[state.gear - 2] ?? currentGearRatio
      if (state.rpm * (lowerRatio / currentGearRatio) < DOWNSHIFT_MAX_RPM) {
        state.gear -= 1
        state.shiftTimer = SHIFT_DURATION * 0.75
        state.sinceShift = 0
      }
    }
  }

  // 4. Engine drive & braking torque
  const shiftMult = state.shiftTimer > 0 ? 0.15 : 1.0
  const redlineCut = state.rpm >= REDLINE_RPM - 120 ? 0.15 : 1.0
  const revSpeedCut =
    state.direction === 'REV' && Math.abs(forwardSpeedMs) > MAX_REVERSE_SPEED ? 0 : 1
  const dirSign = state.direction === 'FWD' ? 1 : -1

  const engineTorque =
    config.peakTorque *
    normalizedEngineTorque(state.rpm) *
    state.smoothedThrottle *
    shiftMult *
    redlineCut *
    revSpeedCut

  // Off-throttle engine braking (adds authentic weight when lifting)
  let engineBrake = 0
  if (state.smoothedThrottle < 0.06 && Math.abs(forwardSpeedMs) > 1.5) {
    const friction = 14 + 0.0045 * state.rpm
    engineBrake = friction * clamp(state.rpm / 2200, 0.2, 1) * (forwardSpeedMs >= 0 ? -1 : 1)
  }

  const efficiency = 0.88
  const totalAxleTorque =
    (engineTorque * dirSign + engineBrake) * currentGearRatio * config.finalDrive * efficiency

  const frontAxleTorque = totalAxleTorque * config.frontDriveShare
  const rearAxleTorque = totalAxleTorque * (1 - config.frontDriveShare)

  // Clutch-type limited-slip differential on rear axle so RWD/AWD holds drifts cleanly
  const lsdDelta = clamp(110 * ((wheels[2]?.omega ?? 0) - (wheels[3]?.omega ?? 0)), -420, 420)

  const wheelDriveTorque: [number, number, number, number] = [
    frontAxleTorque * 0.5,
    frontAxleTorque * 0.5,
    rearAxleTorque * 0.5 - lsdDelta,
    rearAxleTorque * 0.5 + lsdDelta,
  ]

  // 5. Braking with 65/35 bias, simple ABS modulation, and rear handbrake lock
  const wheelBrakeTorque: [number, number, number, number] = [0, 0, 0, 0]
  const absSpeed = Math.abs(forwardSpeedMs)

  for (let i = 0; i < 4; i++) {
    const wheel = wheels[i]
    if (!wheel) continue
    const isFront = i < 2
    const baseMax = isFront ? config.brakeTorqueFront : config.brakeTorqueRear
    let torque = baseMax * rawBrake

    const applyAbs =
      config.absEnabled && absSpeed > 3.0 && rawBrake > 0.1 && (isFront || handbrake < 0.2)
    let absMult = 1
    if (applyAbs && Math.abs(wheel.slipRatio) > 0.18) {
      absMult = clamp(1 - (Math.abs(wheel.slipRatio) - 0.18) * 5.5, 0.25, 1)
      wheel.absActive = true
    } else {
      wheel.absActive = false
    }
    const prevFilter = state.absFilter[i] ?? 1
    const nextFilter = prevFilter + (absMult - prevFilter) * (1 - Math.exp(-dt / 0.045))
    state.absFilter[i] = nextFilter
    torque *= nextFilter

    if (!isFront && handbrake > 0.05) {
      torque = Math.max(torque, config.handbrakeTorque * handbrake)
      wheelDriveTorque[i] = 0
    }
    wheelBrakeTorque[i] = torque
  }

  return {
    wheelDriveTorque,
    wheelBrakeTorque,
    throttleOut: state.smoothedThrottle,
    brakeOut: rawBrake,
    handbrakeOut: handbrake,
    shifting: state.shiftTimer > 0,
  }
}
