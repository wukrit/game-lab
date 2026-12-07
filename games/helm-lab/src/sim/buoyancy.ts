import { velocityAt } from './currents.ts'
import {
  addScaledVec3InPlace,
  addVec3,
  addVec3InPlace,
  basisFromQuat,
  basisInverseMulVec3,
  basisMulVec3,
  clamp,
  crossVec3,
  dotVec3,
  lengthSqVec3,
  lengthVec3,
  normalizeVec3,
  smoothstep,
  subVec3,
  vec3,
} from './math.ts'
import { DEEP_DEPTH, depthAt, isReefAt } from './seabed.ts'
import type {
  HullState,
  ScenarioSpec,
  ShipConfig,
  StepOutput,
  Telemetry,
  Vec3,
  WaveSample,
} from './types.ts'
import { ProbeState } from './types.ts'
import { sampleFast } from './waves.ts'

/**
 * Eight-probe Gerstner buoyancy.
 *
 * The body origin is the centre of mass, so each probe contributes a world point impulse at its
 * offset. Probe stiffness is calibrated so flat water at hull y = 0 exactly balances gravity,
 * depth is saturated at the draft limit, and per-probe heave/angular damping is clamped so it
 * can never reverse a velocity on a long physics step.
 */

export const PROBE_COUNT = 8
export const GRAVITY = 9.81
export const DAMPING_CAP = 0.85
export const MAX_DEPTH_FACTOR = 1.4
export const BOW_SLAM_MIN_ENTRY = 0.4
export const BOW_SLAM_RAPID_ENTRY = 2.0
export const BOW_SLAM_MIN_DEPTH = 0.05
/** Sum of the squared base lateral fractions: 2 * (0.22^2 + 0.34^2 + 0.34^2 + 0.26^2). */
export const PROBE_X2_SUM = 0.6944
/** Barrass shallow-water squat: extra sinkage per (m/s)^2 of speed through water. */
export const SQUAT_COEFF = 0.014
export const SQUAT_MAX_FORCE_FRAC = 0.35
/** Coulomb friction for a keel dragging over soft sand, and over hard rock / reef. */
export const GROUND_FRICTION_SAND = 0.45
export const GROUND_FRICTION_REEF = 0.9
/** Seabed reaction stiffening per hull draft of penetration: soft sand stops the keel early. */
export const GROUND_STIFF_SCALE = 4

const UP = vec3(0, 1, 0)
const DOWN = vec3(0, -1, 0)

/**
 * Lateral probe scale that places the linear metacentric height at `config.gm_roll`.
 * Probes sit a rest depth below the centre of mass, which subtracts that depth from linear
 * metacentric height, and righting_stiffness adds a gravity-normalized term.
 */
export function probeXScale(config: ShipConfig): number {
  const restDepth = Math.max(config.rest_depth, 0.05)
  const weight = Math.max(config.mass * GRAVITY, 1)
  const denom = PROBE_X2_SUM * config.hull_beam * config.hull_beam
  if (denom < 0.0001) return 1
  const needed = config.gm_roll + restDepth - config.righting_stiffness / weight
  const ratio = (needed * PROBE_COUNT * restDepth) / denom
  return Math.sqrt(clamp(ratio, 0.1, 1))
}

/** Linear metacentric height produced by the scaled probe geometry (metres). */
export function effectiveGm(config: ShipConfig): number {
  const restDepth = Math.max(config.rest_depth, 0.05)
  const weight = Math.max(config.mass * GRAVITY, 1)
  const scale = probeXScale(config)
  const probeArea = scale * scale * PROBE_X2_SUM * config.hull_beam * config.hull_beam
  const probeTerm = probeArea / (PROBE_COUNT * restDepth)
  return probeTerm - restDepth + config.righting_stiffness / weight
}

export function buildProbes(config: ShipConfig): ProbeState[] {
  const probes: ProbeState[] = []
  const length = config.hull_length
  const beam = config.hull_beam
  const xScale = probeXScale(config)
  const depthY = -config.rest_depth
  addProbe(probes, -beam * 0.22 * xScale, -0.44 * length, depthY, true)
  addProbe(probes, beam * 0.22 * xScale, -0.44 * length, depthY, true)
  addProbe(probes, -beam * 0.34 * xScale, -0.16 * length, depthY, false)
  addProbe(probes, beam * 0.34 * xScale, -0.16 * length, depthY, false)
  addProbe(probes, -beam * 0.34 * xScale, 0.16 * length, depthY, false)
  addProbe(probes, beam * 0.34 * xScale, 0.16 * length, depthY, false)
  addProbe(probes, -beam * 0.26 * xScale, 0.42 * length, depthY, false)
  addProbe(probes, beam * 0.26 * xScale, 0.42 * length, depthY, false)
  return probes
}

function addProbe(
  probes: ProbeState[],
  localX: number,
  localZ: number,
  localY: number,
  isBow: boolean,
): void {
  const probe = new ProbeState()
  probe.localPos = vec3(localX, localY, localZ)
  probe.weight = 1 / PROBE_COUNT
  probe.isBow = isBow
  probes.push(probe)
}

/**
 * Applies probe buoyancy, heave damping, bow-slam peaks, righting and angular damping, then the
 * shallow-water squat, per-probe seabed grounding and under-keel clearance when a scenario is
 * supplied. Returns the mean water velocity at the probes for keel hydrodynamics.
 */
export function applyBuoyancy(
  hull: HullState,
  config: ShipConfig,
  probes: ProbeState[],
  wrappedT: number,
  waveParams: Float64Array,
  dt: number,
  out: StepOutput,
  waveSample: WaveSample,
  telemetry: Telemetry,
  scenario: ScenarioSpec | null = null,
  gmEffective = -1,
): Vec3 {
  const basis = basisFromQuat(hull.quat)
  const probeTotal = Math.max(probes.length, 1)
  const restDepth = Math.max(config.rest_depth, 0.05)
  const stiffness = (config.mass * GRAVITY) / (probeTotal * restDepth)
  const maxDepth = config.hull_draft * MAX_DEPTH_FACTOR
  const dampingCoeff = config.buoyancy_damping / probeTotal
  const dampingCap = (DAMPING_CAP * config.mass) / probeTotal
  const safeDt = Math.max(dt, 0.000001)
  const meanWaterVel = vec3()
  let submergedCount = 0
  let currVel = vec3()
  let keelBelowProbe = 0
  let minUkc = DEEP_DEPTH
  let anyAground = false

  if (scenario === null) {
    telemetry.ukc = DEEP_DEPTH
    telemetry.aground = false
  } else {
    currVel = velocityAt(hull.pos.x, hull.pos.z, scenario)
    // Probes sit `rest_depth` below the centre of mass and the nominal keel sits `hull_draft`
    // down, so the keel runs this far under every probe's world position.
    keelBelowProbe = Math.max(config.hull_draft - config.rest_depth, 0)
    const centerDepth = depthAt(hull.pos.x, hull.pos.z, scenario)
    if (centerDepth < 4 * config.hull_draft) {
      // Barrass squat: sinkage grows with speed through water and with how little water is
      // left under the keel, applied as capped downward suction rather than moving the hull.
      const vStwX = hull.vel.x - currVel.x
      const vStwZ = hull.vel.z - currVel.z
      const vStw = Math.sqrt(vStwX * vStwX + vStwZ * vStwZ)
      const squatIn = 1.2 * config.hull_draft
      const squatOut = 4 * config.hull_draft
      const shallowT = 1 - smoothstep(squatIn, squatOut, centerDepth)
      const squatM = SQUAT_COEFF * vStw * vStw * shallowT
      const kTotal = (config.mass * GRAVITY) / restDepth
      let squatForce = kTotal * squatM
      squatForce = Math.min(squatForce, config.mass * GRAVITY * SQUAT_MAX_FORCE_FRAC)
      addScaledVec3InPlace(out.centralImpulse, DOWN, squatForce * dt)
    }
  }

  for (const probe of probes) {
    const offset = basisMulVec3(basis, probe.localPos)
    const worldPos = addVec3(hull.pos, offset)
    const probeVel = addVec3(hull.vel, crossVec3(hull.angVel, offset))
    sampleFast(waveParams, worldPos.x, worldPos.z, wrappedT, waveSample)
    const depth = waveSample.height - worldPos.y
    const wasSubmerged = probe.submergedDepth > 0
    probe.worldPos = worldPos
    probe.waterHeight = waveSample.height
    probe.submergedDepth = clamp(depth, 0, maxDepth)
    probe.force = vec3()
    addVec3InPlace(meanWaterVel, waveSample.velocity)

    if (scenario !== null) {
      const probeDepth = depthAt(worldPos.x, worldPos.z, scenario)
      const seabedY = -probeDepth
      const probeKeelY = worldPos.y - keelBelowProbe
      const clearance = probeKeelY - seabedY
      minUkc = Math.min(minUkc, clearance)
      if (clearance < 0) {
        anyAground = true
        const pen = -clearance
        const stiff = 1 + (GROUND_STIFF_SCALE * pen) / Math.max(config.hull_draft, 0.2)
        const fN = ((config.mass * GRAVITY) / probeTotal) * stiff
        const seabedDampLimit = dampingCap * Math.abs(probeVel.y)
        let seabedDamp = -dampingCoeff * probeVel.y * dt
        seabedDamp = clamp(seabedDamp, -seabedDampLimit, seabedDampLimit)
        const normalImp = Math.max(fN * dt + seabedDamp, 0)
        let mu = GROUND_FRICTION_SAND
        if (isReefAt(worldPos.x, worldPos.z, scenario)) mu = GROUND_FRICTION_REEF
        const horizVel = vec3(probeVel.x, 0, probeVel.z)
        const hSpeed = lengthVec3(horizVel)
        let fricImp = vec3()
        if (hSpeed > 0.001) {
          const slideCap = ((DAMPING_CAP * config.mass) / probeTotal) * hSpeed
          const fricMag = Math.min(mu * normalImp, slideCap)
          fricImp = vec3(-(horizVel.x / hSpeed) * fricMag, 0, -(horizVel.z / hSpeed) * fricMag)
        }
        out.addPointImpulse(addVec3(vec3(0, normalImp, 0), fricImp), offset)
      }
    }

    if (depth <= 0) continue

    submergedCount += 1
    const relVy = probeVel.y - waveSample.velocity.y
    let dampImpulse = -dampingCoeff * relVy * dt
    const dampLimit = dampingCap * Math.abs(relVy)
    dampImpulse = clamp(dampImpulse, -dampLimit, dampLimit)
    const archimedes = stiffness * probe.submergedDepth * dt
    const impulse = vec3(0, archimedes + dampImpulse, 0)
    out.addPointImpulse(impulse, offset)
    probe.force = vec3(impulse.x / safeDt, impulse.y / safeDt, impulse.z / safeDt)

    if (probe.isBow && probe.submergedDepth > BOW_SLAM_MIN_DEPTH) {
      const entrySpeed = -relVy
      let slam = 0
      if (!wasSubmerged && entrySpeed > BOW_SLAM_MIN_ENTRY) {
        slam = entrySpeed
      } else if (entrySpeed > BOW_SLAM_RAPID_ENTRY) {
        slam = entrySpeed
      }
      if (slam > telemetry.bowSlamImpact) telemetry.bowSlamImpact = slam
    }
  }

  if (scenario !== null) {
    telemetry.ukc = clamp(minUkc, -2, DEEP_DEPTH)
    telemetry.aground = anyAground
  }
  telemetry.submergedFraction = submergedCount / probeTotal
  telemetry.gmEffective = gmEffective >= 0 ? gmEffective : effectiveGm(config)
  telemetry.gunportClearance = 0
  if (probes.length >= 6) {
    const p2 = probes[2]
    const p3 = probes[3]
    const p4 = probes[4]
    const p5 = probes[5]
    if (p2 && p3 && p4 && p5) {
      const portWaterY = (p2.waterHeight + p4.waterHeight) * 0.5
      const stbdWaterY = (p3.waterHeight + p5.waterHeight) * 0.5
      const gunY = config.hull_draft * 0.65
      const portY = addVec3(hull.pos, basisMulVec3(basis, vec3(-0.5 * config.hull_beam, gunY, 0))).y
      const stbdY = addVec3(hull.pos, basisMulVec3(basis, vec3(0.5 * config.hull_beam, gunY, 0))).y
      telemetry.gunportClearance = Math.min(portY - portWaterY, stbdY - stbdWaterY)
    }
  }
  if (probes.length > 0) {
    const invCount = 1 / probes.length
    meanWaterVel.x *= invCount
    meanWaterVel.y *= invCount
    meanWaterVel.z *= invCount
  }
  // The tide is uniform over one hull: zero for slack water, so calm scenarios are unchanged.
  meanWaterVel.x += currVel.x
  meanWaterVel.y += currVel.y
  meanWaterVel.z += currVel.z

  // Angle-shaped GZ righting: gzShape tapers the restoring lever as the deck heels, and the
  // guard ramps smoothly (no kink) past ~25 deg, so heavy gusts heel dramatically without
  // capsizing.
  const up = basis.y
  const gzShape = 0.65 + 0.35 * up.y
  const guard = 1 + 16 * smoothstep(0.9, 0.55, up.y)
  const rightingAxis = crossVec3(up, UP)
  addScaledVec3InPlace(
    out.torqueImpulse,
    rightingAxis,
    config.righting_stiffness * gzShape * guard * dt,
  )
  if (submergedCount > 0) {
    const localAng = basisInverseMulVec3(basis, hull.angVel)
    let flatFwd = vec3(-basis.z.x, 0, -basis.z.z)
    if (lengthSqVec3(flatFwd) < 0.000001) {
      flatFwd = vec3(0, 0, -1)
    } else {
      flatFwd = normalizeVec3(flatFwd)
    }
    const vFwd = dotVec3(subVec3(hull.vel, meanWaterVel), flatFwd)
    const yawSpeedScale = 0.35 + 0.65 * clamp(Math.abs(vFwd) / 4, 0, 1)
    const rollLimit = DAMPING_CAP * config.inertia_z * Math.abs(localAng.z)
    const pitchLimit = DAMPING_CAP * config.inertia_x * Math.abs(localAng.x)
    const yawLimit = DAMPING_CAP * config.inertia_y * Math.abs(localAng.y)
    const rollTarget = config.roll_damping * localAng.z * dt
    const pitchTarget = config.pitch_damping * localAng.x * dt
    const yawTarget = config.yaw_damping * yawSpeedScale * localAng.y * dt
    const rollImpulse = -clamp(rollTarget, -rollLimit, rollLimit)
    const pitchImpulse = -clamp(pitchTarget, -pitchLimit, pitchLimit)
    const yawImpulse = -clamp(yawTarget, -yawLimit, yawLimit)
    const localDamp = vec3(pitchImpulse, yawImpulse, rollImpulse)
    const dampWorld = basisMulVec3(basis, localDamp)
    addScaledVec3InPlace(out.torqueImpulse, dampWorld, submergedCount / probeTotal)
  }

  return meanWaterVel
}
