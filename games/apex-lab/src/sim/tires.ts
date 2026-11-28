import type RAPIER from '@dimforge/rapier3d-compat'
import {
  addVec3,
  clamp,
  crossVec3,
  degToRad,
  dotVec3,
  normalizeVec3,
  rotateVec3ByQuat,
  scaleVec3,
  smoothstep,
  subVec3,
} from './math.ts'
import { SURFACE_PROPS } from './scenarios.ts'
import type { Quat, Vec3, VehicleConfig, WheelState } from './types.ts'

const WHEEL_INERTIA = 1.35 // kg·m² per wheel
const LOW_SPEED_V0 = 1.0
const S_SLIDE = 2.3
const OMEGA_LOCK_BAND = 4.0

export function stepTires(
  chassis: RAPIER.RigidBody,
  chassisPos: Vec3,
  chassisQuat: Quat,
  chassisVel: Vec3,
  chassisAngVel: Vec3,
  wheels: WheelState[],
  driveTorques: readonly [number, number, number, number],
  brakeTorques: readonly [number, number, number, number],
  handbrake: number,
  config: VehicleConfig,
  dt: number,
): void {
  const fzStatic = config.mass * 9.81 * 0.25
  const alphaPeakRad = Math.max(0.05, degToRad(config.alphaPeakDeg))
  const tanAlphaPeak = Math.tan(alphaPeakRad)
  const kappaPeak = Math.max(0.04, config.kappaPeak)

  for (let i = 0; i < wheels.length; i++) {
    const wheel = wheels[i]
    if (!wheel) continue

    const driveTorque = driveTorques[i] ?? 0
    const brakeTorqueMax = brakeTorques[i] ?? 0

    // Airborne wheel: integrate drive/brake torque freely and clear contact forces
    if (!wheel.grounded || wheel.normalForce <= 1) {
      const viscBrake = clamp(
        (brakeTorqueMax / OMEGA_LOCK_BAND) * wheel.omega,
        -brakeTorqueMax,
        brakeTorqueMax,
      )
      const dragTorque = wheel.omega * 0.4
      const nextOmega = wheel.omega + ((driveTorque - viscBrake - dragTorque) / WHEEL_INERTIA) * dt
      // Prevent braking from reversing omega in a single step
      wheel.omega =
        brakeTorqueMax > 1 &&
        Math.sign(nextOmega) !== Math.sign(wheel.omega) &&
        Math.abs(driveTorque) < 10
          ? 0
          : clamp(nextOmega, -160, 160)
      wheel.spinAngle = (wheel.spinAngle + wheel.omega * dt) % (Math.PI * 2)
      wheel.slipRatio = 0
      wheel.slipAngle = 0
      wheel.combinedSlip = 0
      wheel.longForce = 0
      wheel.latForce = 0
      wheel.worldForceVec = { x: 0, y: 0, z: 0 }
      continue
    }

    // Wheel local forward (-Z rotated by steerAngle around +Y)
    const cosS = Math.cos(wheel.steerAngle)
    const sinS = Math.sin(wheel.steerAngle)
    const localWheelForward: Vec3 = { x: -sinS, y: 0, z: -cosS }
    const worldWheelForwardRaw = rotateVec3ByQuat(localWheelForward, chassisQuat)

    const n = wheel.worldContactNormal
    // Project wheel forward into contact plane
    const fProj = subVec3(worldWheelForwardRaw, scaleVec3(n, dotVec3(worldWheelForwardRaw, n)))
    const f = normalizeVec3(fProj)
    // Right in contact plane: forward × normal (right-handed +Y up, -Z forward => +X right)
    const r = normalizeVec3(crossVec3(f, n))

    // Contact point velocity: v_cm + omega × (contactPoint - cm)
    const arm = subVec3(wheel.worldContactPoint, chassisPos)
    const vContact = addVec3(chassisVel, crossVec3(chassisAngVel, arm))
    const vLong = dotVec3(vContact, f)
    const vLat = dotVec3(vContact, r)

    // Slip ratio & slip angle with low-speed denominator clamp + relaxation filter
    const vWheel = wheel.omega * config.wheelRadius
    const rawKappa = clamp(
      (vWheel - vLong) / Math.max(Math.abs(vLong), Math.abs(vWheel), LOW_SPEED_V0),
      -1.5,
      1.5,
    )
    const rawAlpha = Math.atan2(vLat, Math.max(Math.abs(vLong), LOW_SPEED_V0))

    const relaxAlpha = 1 - Math.exp(-dt / 0.035)
    wheel.slipRatio += (rawKappa - wheel.slipRatio) * relaxAlpha
    wheel.slipAngle += (rawAlpha - wheel.slipAngle) * relaxAlpha

    const sx = wheel.slipRatio / kappaPeak
    const sy = Math.tan(wheel.slipAngle) / tanAlphaPeak
    const s = Math.hypot(sx, sy)
    wheel.combinedSlip = s

    // Piecewise grip curve: linear rise to peak (s=1), smooth falloff to slideGrip
    let grip = 0
    if (s <= 1) {
      grip = s
    } else {
      const t = smoothstep((s - 1) / (S_SLIDE - 1))
      grip = 1 - (1 - config.slideGrip) * t
    }

    // Surface multiplier + mild load sensitivity
    const surf = SURFACE_PROPS[wheel.surface]
    const baseMu = wheel.isFront ? config.muFront : config.muRear
    const loadRatio = clamp(wheel.normalForce / Math.max(100, fzStatic), 0.25, 3.0)
    const loadSens = loadRatio ** -0.09
    const muEff = baseMu * surf.mu * loadSens

    // Handbrake reduces rear lateral grip so rear breaks loose progressively
    const latGripMult =
      !wheel.isFront && handbrake > 0.05 ? 1 - (1 - config.handbrakeLatGrip) * handbrake : 1

    const forceMag = muEff * wheel.normalForce * grip
    let fx = s > 1e-5 ? forceMag * (sx / s) : 0
    let fy = s > 1e-5 ? -forceMag * (sy / s) * latGripMult : 0

    // Rolling resistance opposing longitudinal travel
    if (Math.abs(vLong) > 0.1) {
      fx -= Math.sign(vLong) * surf.rollingDrag * wheel.normalForce
    }

    // Low-speed viscous damping (< 3 m/s) for crisp stops without jitter
    const speedMag = Math.hypot(vLong, vLat)
    if (speedMag < 3.0 && Math.abs(driveTorque) < 25) {
      const lowBlend = 1 - speedMag / 3.0
      const maxLowF = muEff * wheel.normalForce * 0.55
      const cornerMass = config.mass * 0.25
      fy += clamp(-cornerMass * 3.5 * vLat * lowBlend, -maxLowF, maxLowF)
      if (brakeTorqueMax > 50) {
        fx += clamp(-cornerMass * 4.5 * vLong * lowBlend, -maxLowF, maxLowF)
      }
    }

    // Enforce combined friction ellipse cap
    const maxF = muEff * wheel.normalForce * 1.05
    const fLen = Math.hypot(fx, fy)
    if (fLen > maxF && fLen > 1e-5) {
      const scale = maxF / fLen
      fx *= scale
      fy *= scale
    }

    wheel.longForce = fx
    wheel.latForce = fy

    const worldTireForce = addVec3(scaleVec3(f, fx), scaleVec3(r, fy))
    wheel.worldForceVec = worldTireForce
    chassis.applyImpulseAtPoint(scaleVec3(worldTireForce, dt), wheel.worldContactPoint, true)

    // Integrate wheel angular velocity with viscous brake & ground reaction torque
    const groundTorque = -fx * config.wheelRadius
    const viscBrake = clamp(
      (brakeTorqueMax / OMEGA_LOCK_BAND) * wheel.omega,
      -brakeTorqueMax,
      brakeTorqueMax,
    )
    const prevOmega = wheel.omega
    let nextOmega = prevOmega + ((driveTorque + groundTorque - viscBrake) / WHEEL_INERTIA) * dt

    // Prevent pure braking from flipping wheel spin sign
    if (
      brakeTorqueMax > 50 &&
      Math.abs(driveTorque) < 20 &&
      Math.sign(nextOmega) !== Math.sign(prevOmega)
    ) {
      nextOmega = 0
    }
    // Lock rear wheel cleanly under heavy handbrake at low omega
    if (!wheel.isFront && handbrake > 0.5 && Math.abs(nextOmega) < 3.0) {
      nextOmega = 0
    }

    wheel.omega = clamp(nextOmega, -160, 160)
    wheel.spinAngle = (wheel.spinAngle + wheel.omega * dt) % (Math.PI * 2)
  }
}
