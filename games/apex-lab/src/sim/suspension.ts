import RAPIER from '@dimforge/rapier3d-compat'
import { addVec3, clamp, dotVec3, rotateVec3ByQuat, scaleVec3 } from './math.ts'
import { querySurfaceAt } from './scenarios.ts'
import type { Quat, ScenarioSpec, Vec3, VehicleConfig, WheelSpec, WheelState } from './types.ts'

const RAY_ORIGIN_LIFT = 0.08
const MAX_WHEEL_FORCE_MULT = 3.2

export interface SuspensionStepOutput {
  groundedCount: number
  landingImpact: number
}

export function stepSuspension(
  world: RAPIER.World,
  chassis: RAPIER.RigidBody,
  chassisPos: Vec3,
  chassisQuat: Quat,
  specs: readonly WheelSpec[],
  wheels: WheelState[],
  scenario: ScenarioSpec,
  config: VehicleConfig,
  dt: number,
  wasAirborne: boolean,
): SuspensionStepOutput {
  const upWorld = rotateVec3ByQuat({ x: 0, y: 1, z: 0 }, chassisQuat)
  const downWorld = scaleVec3(upWorld, -1)
  const maxRayDist = config.restLength + config.wheelRadius + RAY_ORIGIN_LIFT
  const maxForce = config.mass * 9.81 * MAX_WHEEL_FORCE_MULT

  let groundedCount = 0
  let maxLandingForce = 0

  // 1. Cast rays & compute individual spring + damper + bump-stop forces
  const rawForces = [0, 0, 0, 0]

  for (let i = 0; i < specs.length; i++) {
    const spec = specs[i]
    const wheel = wheels[i]
    if (!spec || !wheel) continue

    const hpWorld = addVec3(chassisPos, rotateVec3ByQuat(spec.localHardpoint, chassisQuat))
    wheel.worldHardpoint = hpWorld

    const rayOrigin = addVec3(hpWorld, scaleVec3(upWorld, RAY_ORIGIN_LIFT))
    const ray = new RAPIER.Ray(rayOrigin, downWorld)
    const hit = world.castRayAndGetNormal(
      ray,
      maxRayDist,
      true,
      undefined,
      undefined,
      undefined,
      chassis,
    )

    const validHit = hit !== null && dotVec3(hit.normal, { x: 0, y: 1, z: 0 }) >= 0.35

    if (validHit && hit) {
      const distFromHardpoint = Math.max(0, hit.timeOfImpact - RAY_ORIGIN_LIFT)
      const suspLength = clamp(
        distFromHardpoint - config.wheelRadius,
        config.restLength - config.maxTravel,
        config.restLength,
      )
      const prevCompression = wheel.compression
      const compression = clamp(config.restLength - suspLength, 0, config.maxTravel)
      const rawVel = (compression - prevCompression) / dt
      const filteredVel = wheel.grounded
        ? wheel.compressionVel + (rawVel - wheel.compressionVel) * Math.min(1, dt / 0.018)
        : clamp(rawVel, -4, 4)

      const k = spec.isFront ? config.springFront : config.springRear
      const c = filteredVel >= 0 ? config.damperComp : config.damperReb
      const springForce = k * compression
      const damperForce = c * filteredVel

      let bumpForce = 0
      if (compression > config.bumpEngage) {
        const over = compression - config.bumpEngage
        bumpForce = config.bumpRate * over * over
      }

      rawForces[i] = springForce + damperForce + bumpForce

      const contactPt = addVec3(rayOrigin, scaleVec3(downWorld, hit.timeOfImpact))
      const surface = querySurfaceAt(scenario, contactPt.x, contactPt.z)

      wheel.grounded = true
      wheel.surface = surface.surface
      wheel.suspensionLength = suspLength
      wheel.compression = compression
      wheel.compressionRatio = config.maxTravel > 0 ? compression / config.maxTravel : 0
      wheel.compressionVel = filteredVel
      wheel.worldContactPoint = contactPt
      wheel.worldContactNormal = { x: hit.normal.x, y: hit.normal.y, z: hit.normal.z }

      groundedCount += 1
    } else {
      wheel.grounded = false
      wheel.surface = 'asphalt'
      wheel.suspensionLength = Math.min(config.restLength, wheel.suspensionLength + dt * 1.8)
      wheel.compression = Math.max(0, config.restLength - wheel.suspensionLength)
      wheel.compressionRatio = config.maxTravel > 0 ? wheel.compression / config.maxTravel : 0
      wheel.compressionVel = 0
      wheel.normalForce = 0
      wheel.worldContactPoint = addVec3(
        hpWorld,
        scaleVec3(downWorld, wheel.suspensionLength + config.wheelRadius),
      )
      wheel.worldContactNormal = upWorld
      wheel.worldForceVec = { x: 0, y: 0, z: 0 }
    }
  }

  // 2. Anti-roll bars (front axle: 0/1, rear axle: 2/3)
  const applyArb = (leftIdx: number, rightIdx: number, stiffness: number) => {
    const wl = wheels[leftIdx]
    const wr = wheels[rightIdx]
    if (!wl || !wr || (!wl.grounded && !wr.grounded)) return
    const diff = wl.compression - wr.compression
    const arbForce = diff * stiffness
    if (wl.grounded) rawForces[leftIdx] = (rawForces[leftIdx] ?? 0) + arbForce
    if (wr.grounded) rawForces[rightIdx] = (rawForces[rightIdx] ?? 0) - arbForce
  }
  applyArb(0, 1, config.arbFront)
  applyArb(2, 3, config.arbRear)

  // 3. Clamp normal force and apply suspension impulse along contact normal
  for (let i = 0; i < wheels.length; i++) {
    const wheel = wheels[i]
    if (!wheel?.grounded) continue
    const fz = clamp(rawForces[i] ?? 0, 0, maxForce)
    wheel.normalForce = fz
    if (wasAirborne && fz > maxLandingForce) {
      maxLandingForce = fz
    }

    const impulse = scaleVec3(wheel.worldContactNormal, fz * dt)
    chassis.applyImpulseAtPoint(impulse, wheel.worldContactPoint, true)
  }

  const landingImpact =
    wasAirborne && groundedCount > 0 ? clamp(maxLandingForce / (config.mass * 16), 0, 1) : 0

  return { groundedCount, landingImpact }
}
