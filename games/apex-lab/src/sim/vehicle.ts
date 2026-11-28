import RAPIER from '@dimforge/rapier3d-compat'
import { createDrivetrainState, stepDrivetrain } from './drivetrain.ts'
import {
  clamp,
  copyVec3,
  degToRad,
  dotVec3,
  lerp,
  quatFromEulerXYZ,
  radToDeg,
  rotateVec3ByQuat,
  scaleVec3,
  vec3,
} from './math.ts'
import { createScenarioSpec } from './scenarios.ts'
import { stepSuspension } from './suspension.ts'
import { stepTires } from './tires.ts'
import type {
  ChassisTransform,
  DriveInput,
  DrivingScenarioId,
  ScenarioSpec,
  VehicleConfig,
  VehicleSnapshot,
  WheelSpec,
  WheelState,
} from './types.ts'

const SUBSTEPS = 2
const GRAVITY = -9.81
const AIR_DENSITY = 1.225

let rapierInitPromise: Promise<void> | null = null

export function initRapier(): Promise<void> {
  if (!rapierInitPromise) {
    rapierInitPromise = RAPIER.init()
  }
  return rapierInitPromise
}

function createWheelSpecs(config: VehicleConfig): WheelSpec[] {
  const halfTrack = config.trackWidth * 0.5
  const frontZ = -config.wheelbase * 0.48
  const rearZ = config.wheelbase * 0.52
  // Hardpoint sits slightly above CoM so static sag puts chassis cleanly at comHeight
  const hpY = 0.04
  return [
    { id: 'FL', isFront: true, isLeft: true, localHardpoint: { x: -halfTrack, y: hpY, z: frontZ } },
    { id: 'FR', isFront: true, isLeft: false, localHardpoint: { x: halfTrack, y: hpY, z: frontZ } },
    { id: 'RL', isFront: false, isLeft: true, localHardpoint: { x: -halfTrack, y: hpY, z: rearZ } },
    { id: 'RR', isFront: false, isLeft: false, localHardpoint: { x: halfTrack, y: hpY, z: rearZ } },
  ]
}

function createInitialWheels(specs: readonly WheelSpec[], config: VehicleConfig): WheelState[] {
  return specs.map((s) => ({
    id: s.id,
    isFront: s.isFront,
    isLeft: s.isLeft,
    grounded: false,
    surface: 'asphalt',
    suspensionLength: config.restLength,
    compression: 0,
    compressionRatio: 0,
    compressionVel: 0,
    normalForce: 0,
    steerAngle: 0,
    spinAngle: 0,
    omega: 0,
    slipRatio: 0,
    slipAngle: 0,
    combinedSlip: 0,
    longForce: 0,
    latForce: 0,
    worldHardpoint: vec3(),
    worldContactPoint: vec3(),
    worldContactNormal: vec3(0, 1, 0),
    worldForceVec: vec3(),
    absActive: false,
  }))
}

function readChassis(body: RAPIER.RigidBody): ChassisTransform {
  const t = body.translation()
  const r = body.rotation()
  const v = body.linvel()
  const w = body.angvel()
  return {
    pos: { x: t.x, y: t.y, z: t.z },
    quat: { x: r.x, y: r.y, z: r.z, w: r.w },
    vel: { x: v.x, y: v.y, z: v.z },
    angVel: { x: w.x, y: w.y, z: w.z },
  }
}

export interface VehicleSim {
  readonly seed: number
  readonly scenario: DrivingScenarioId
  readonly scenarioSpec: ScenarioSpec
  readonly wheelSpecs: readonly WheelSpec[]
  config: VehicleConfig
  step(input: DriveInput, dt: number): VehicleSnapshot
  getSnapshot(): VehicleSnapshot
  applyLiveConfig(next: Partial<VehicleConfig>): void
  dispose(): void
}

export async function createVehicleSimInstance(
  seed: number,
  scenario: DrivingScenarioId,
  initialConfig: VehicleConfig,
): Promise<VehicleSim> {
  await initRapier()
  const config: VehicleConfig = { ...initialConfig }
  const scenarioSpec = createScenarioSpec(scenario)

  const world = new RAPIER.World({ x: 0, y: GRAVITY, z: 0 })
  world.numSolverIterations = 8

  // 1. Thick static ground collider (>= 0.5m thick so high-speed jumps never tunnel)
  const groundBody = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(0, -0.5, 0))
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(scenarioSpec.groundHalfX, 0.5, scenarioSpec.groundHalfZ).setFriction(
      0.8,
    ),
    groundBody,
  )

  // Static proving-ground ramps, bumps, banks & barriers
  for (const box of scenarioSpec.boxes) {
    const q = quatFromEulerXYZ(box.rot.x, box.rot.y, box.rot.z)
    const b = world.createRigidBody(
      RAPIER.RigidBodyDesc.fixed().setTranslation(box.pos.x, box.pos.y, box.pos.z).setRotation(q),
    )
    world.createCollider(
      RAPIER.ColliderDesc.cuboid(
        box.halfExtents.x,
        box.halfExtents.y,
        box.halfExtents.z,
      ).setFriction(0.7),
      b,
    )
  }

  // Dynamic lightweight slalom cones (fun to clip!)
  for (const cone of scenarioSpec.cones) {
    const cb = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(cone.x, 0.35, cone.z)
        .setLinearDamping(0.8)
        .setAngularDamping(0.8),
    )
    world.createCollider(RAPIER.ColliderDesc.cylinder(0.35, 0.2).setDensity(0.15), cb)
  }

  // 2. Dynamic chassis rigid body with low CoM & explicit inertia
  const spawnQuat = quatFromEulerXYZ(0, scenarioSpec.spawnYaw, 0)
  const spawnY = Math.max(scenarioSpec.spawnPos.y, config.comHeight + 0.2)
  const chassis = world.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(scenarioSpec.spawnPos.x, spawnY, scenarioSpec.spawnPos.z)
      .setRotation(spawnQuat)
      .setLinearDamping(0.02)
      .setAngularDamping(0.08)
      .setCcdEnabled(true)
      .setAdditionalSolverIterations(4),
  )

  // Chassis box sits above CoM so the body has realistic ground clearance & low CoM
  const chassisHalfW = config.trackWidth * 0.48
  const chassisHalfH = 0.34
  const chassisHalfL = config.wheelbase * 0.78
  const volume = 8 * chassisHalfW * chassisHalfH * chassisHalfL
  const density = config.mass / Math.max(0.1, volume)
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(chassisHalfW, chassisHalfH, chassisHalfL)
      .setTranslation(0, 0.24, 0)
      .setDensity(density)
      .setFriction(0.25)
      .setRestitution(0.05),
    chassis,
  )

  const wheelSpecs = createWheelSpecs(config)
  const wheels = createInitialWheels(wheelSpecs, config)
  const drivetrain = createDrivetrainState()

  // Optional rolling start for QA scenarios (ramp-jump, bump-gauntlet, skidpad-drift)
  if (scenarioSpec.initialSpeedMs > 0) {
    const fwd = rotateVec3ByQuat({ x: 0, y: 0, z: -1 }, spawnQuat)
    chassis.setLinvel(scaleVec3(fwd, scenarioSpec.initialSpeedMs), true)
    const initOmega = scenarioSpec.initialSpeedMs / config.wheelRadius
    for (const w of wheels) w.omega = initOmega
  }

  let tick = 0
  let elapsed = 0
  let smoothedSteerInput = 0
  let parkTimer = 0
  let wasAirborne = false
  let prevForwardSpeed = scenarioSpec.initialSpeedMs
  let prevLateralSpeed = 0
  let prevChassis = readChassis(chassis)
  let currChassis = readChassis(chassis)

  const telemetry = {
    speedMs: scenarioSpec.initialSpeedMs,
    speedKmh: scenarioSpec.initialSpeedMs * 3.6,
    forwardSpeedMs: scenarioSpec.initialSpeedMs,
    lateralSpeedMs: 0,
    rpm: drivetrain.rpm,
    gear: drivetrain.gear,
    direction: drivetrain.direction,
    shifting: false,
    driftAngleDeg: 0,
    gLong: 0,
    gLat: 0,
    airborne: false,
    groundedWheels: 4,
    steerAngleDeg: 0,
    throttleOut: 0,
    brakeOut: 0,
    handbrakeOut: 0,
    reversingLights: false,
    brakeLights: false,
    landingImpact: 0,
    maxSlip: 0,
  }

  function stepSub(input: DriveInput, subDt: number): void {
    const hasPlayerInput =
      Math.abs(input.steer) > 0.02 ||
      input.throttle > 0.02 ||
      input.brake > 0.02 ||
      input.handbrake > 0.02

    if (hasPlayerInput && chassis.isSleeping()) {
      chassis.wakeUp()
      parkTimer = 0
    }

    const c = readChassis(chassis)
    const forward = rotateVec3ByQuat({ x: 0, y: 0, z: -1 }, c.quat)
    const right = rotateVec3ByQuat({ x: 1, y: 0, z: 0 }, c.quat)
    const up = rotateVec3ByQuat({ x: 0, y: 1, z: 0 }, c.quat)

    const forwardSpeed = dotVec3(c.vel, forward)
    const lateralSpeed = dotVec3(c.vel, right)
    const speedMs = Math.hypot(c.vel.x, c.vel.y, c.vel.z)

    // 1. Speed-sensitive steering + asymmetric digital input smoothing + counter-steer assist
    const targetSteer = clamp(input.steer, -1, 1)
    if (input.digitalSteer) {
      const returning = Math.abs(targetSteer) < Math.abs(smoothedSteerInput)
      const rate = returning ? 11.0 : 5.2
      const diff = targetSteer - smoothedSteerInput
      const stepAmt = Math.sign(diff) * Math.min(Math.abs(diff), rate * subDt)
      smoothedSteerInput += stepAmt
    } else {
      smoothedSteerInput += (targetSteer - smoothedSteerInput) * (1 - Math.exp(-subDt / 0.035))
    }

    const speedFactor = clamp(Math.abs(forwardSpeed) / 38, 0, 1)
    const maxSteerRad = degToRad(lerp(config.maxSteerDeg, config.highSpeedSteerDeg, speedFactor))

    // Counter-steer assist: gently biases steer into the slide when moving forward at speed
    let steerAngle = -smoothedSteerInput * maxSteerRad
    if (forwardSpeed > 4.0 && config.steerAssist > 0) {
      const slipAngleBody = Math.atan2(lateralSpeed, Math.abs(forwardSpeed))
      const counterBias = clamp(
        slipAngleBody * config.steerAssist * 0.55,
        -maxSteerRad * 0.65,
        maxSteerRad * 0.65,
      )
      steerAngle = clamp(steerAngle - counterBias, -maxSteerRad * 1.15, maxSteerRad * 1.15)
    }

    // Mild Ackermann geometry on front wheels
    for (let i = 0; i < 4; i++) {
      const w = wheels[i]
      if (!w) continue
      if (w.isFront) {
        const innerBoost =
          (steerAngle > 0 && w.isLeft) || (steerAngle < 0 && !w.isLeft) ? 1.07 : 0.94
        w.steerAngle = steerAngle * innerBoost
      } else {
        w.steerAngle = 0
      }
    }

    // 2. Suspension raycasts, springs, dampers, bump stops & anti-roll bars
    const suspOut = stepSuspension(
      world,
      chassis,
      c.pos,
      c.quat,
      wheelSpecs,
      wheels,
      scenarioSpec,
      config,
      subDt,
      wasAirborne,
    )
    wasAirborne = suspOut.groundedCount === 0

    // 3. Drivetrain (engine torque, auto gearbox, LSD, ABS brakes, reverse state machine)
    const driveOut = stepDrivetrain(drivetrain, input, forwardSpeed, wheels, config, subDt)

    // 4. Tires (normalized-slip combined friction ellipse + wheel spin)
    stepTires(
      chassis,
      c.pos,
      c.quat,
      c.vel,
      c.angVel,
      wheels,
      driveOut.wheelDriveTorque,
      driveOut.wheelBrakeTorque,
      driveOut.handbrakeOut,
      config,
      subDt,
    )

    // 5. Aerodynamic drag + downforce
    if (speedMs > 1.0) {
      const qDyn = 0.5 * AIR_DENSITY * speedMs * speedMs
      const dragForce = scaleVec3(c.vel, (-qDyn * config.aeroDrag) / speedMs)
      const downForce = scaleVec3(up, -qDyn * config.aeroDownforce)
      chassis.applyImpulse(scaleVec3(dragForce, subDt), true)
      chassis.applyImpulse(scaleVec3(downForce, subDt), true)
    }

    // 6. Subtle yaw-rate stability assist (prevents uncontrollable spinouts while allowing drifts)
    if (suspOut.groundedCount >= 2 && forwardSpeed > 4.0 && config.yawAssist > 0) {
      const desiredYawRate = (forwardSpeed / config.wheelbase) * Math.tan(steerAngle)
      const yawErr = c.angVel.y - desiredYawRate
      const assistScale = driveOut.handbrakeOut > 0.2 ? 0.3 : 1.0
      const correctiveTorqueY = clamp(
        -yawErr * config.mass * 1.45 * config.yawAssist * assistScale,
        -6500,
        6500,
      )
      chassis.applyTorqueImpulse({ x: 0, y: correctiveTorqueY * subDt, z: 0 }, true)
    }

    // 7. Low-speed static parking hold + sleep (zero creep on slopes)
    if (suspOut.groundedCount >= 2 && speedMs < 0.6 && driveOut.throttleOut < 0.05) {
      let totalFz = 0
      for (const w of wheels) totalFz += w.normalForce
      const maxHold = totalFz * 0.9
      const hx = clamp(-config.mass * 10 * c.vel.x, -maxHold, maxHold)
      const hz = clamp(-config.mass * 10 * c.vel.z, -maxHold, maxHold)
      chassis.applyImpulse({ x: hx * subDt, y: 0, z: hz * subDt }, true)

      if (speedMs < 0.14 && !hasPlayerInput) {
        parkTimer += subDt
        if (parkTimer > 0.75) {
          chassis.setLinvel({ x: 0, y: 0, z: 0 }, false)
          chassis.setAngvel({ x: 0, y: 0, z: 0 }, false)
          chassis.sleep()
        }
      } else {
        parkTimer = 0
      }
    } else {
      parkTimer = 0
    }

    // 8. Step Rapier physics
    world.timestep = subDt
    world.step()

    // Update live telemetry
    const post = readChassis(chassis)
    const postFwd = dotVec3(post.vel, forward)
    const postLat = dotVec3(post.vel, right)
    const postSpeed = Math.hypot(post.vel.x, post.vel.y, post.vel.z)

    telemetry.speedMs = postSpeed
    telemetry.speedKmh = postSpeed * 3.6
    telemetry.forwardSpeedMs = postFwd
    telemetry.lateralSpeedMs = postLat
    telemetry.rpm = drivetrain.rpm
    telemetry.gear = drivetrain.gear
    telemetry.direction = drivetrain.direction
    telemetry.shifting = driveOut.shifting
    telemetry.driftAngleDeg =
      postSpeed > 2.5 ? radToDeg(Math.atan2(postLat, Math.abs(postFwd) + 0.5)) : 0
    telemetry.gLong = (postFwd - prevForwardSpeed) / (subDt * 9.81)
    telemetry.gLat = (postLat - prevLateralSpeed) / (subDt * 9.81)
    telemetry.airborne = suspOut.groundedCount === 0
    telemetry.groundedWheels = suspOut.groundedCount
    telemetry.steerAngleDeg = radToDeg(steerAngle)
    telemetry.throttleOut = driveOut.throttleOut
    telemetry.brakeOut = driveOut.brakeOut
    telemetry.handbrakeOut = driveOut.handbrakeOut
    telemetry.reversingLights = drivetrain.direction === 'REV'
    telemetry.brakeLights = driveOut.brakeOut > 0.08 || driveOut.handbrakeOut > 0.1
    telemetry.landingImpact = Math.max(telemetry.landingImpact, suspOut.landingImpact)

    let maxSlip = 0
    for (const w of wheels) {
      if (w.grounded && w.combinedSlip > maxSlip) maxSlip = w.combinedSlip
    }
    telemetry.maxSlip = maxSlip

    prevForwardSpeed = postFwd
    prevLateralSpeed = postLat
  }

  function snapshot(): VehicleSnapshot {
    return {
      seed,
      scenario,
      preset: config.preset,
      tick,
      elapsed,
      prevChassis,
      chassis: currChassis,
      wheels,
      telemetry: { ...telemetry },
    }
  }

  return {
    seed,
    scenario,
    scenarioSpec,
    wheelSpecs,
    config,
    step(input, dt) {
      tick += 1
      elapsed += dt
      telemetry.landingImpact = 0
      prevChassis = {
        pos: copyVec3(vec3(), currChassis.pos),
        quat: { ...currChassis.quat },
        vel: copyVec3(vec3(), currChassis.vel),
        angVel: copyVec3(vec3(), currChassis.angVel),
      }
      const subDt = dt / SUBSTEPS
      for (let s = 0; s < SUBSTEPS; s++) {
        stepSub(input, subDt)
      }
      currChassis = readChassis(chassis)
      return snapshot()
    },
    getSnapshot: snapshot,
    applyLiveConfig(next) {
      Object.assign(config, next)
    },
    dispose() {
      world.free()
    },
  }
}
