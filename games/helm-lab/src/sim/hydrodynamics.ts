import {
  addScaledVec3InPlace,
  addVec3,
  basisFromQuat,
  basisMulVec3,
  clamp,
  crossVec3,
  degToRad,
  dotVec3,
  lengthSqVec3,
  lengthVec3,
  moveToward,
  normalizeVec3,
  scaleVec3,
  sign,
  vec3,
} from './math.ts'
import type {
  HelmInput,
  HullState,
  ScenarioSpec,
  ShipConfig,
  StepOutput,
  Telemetry,
  Vec3,
} from './types.ts'

/**
 * Surge drag (skin resistance plus the `Fr^6` wave-making wall), a low-AR keel hydrofoil at the
 * deep centre of lateral resistance, a real rudder fin with stall/drag/continuous sternway/scull,
 * and the bow-tethered anchor (soft catenary, seabed hold limit and dragging).
 *
 * The body origin is the centre of mass. Only surge drag and the arena boundary push act as
 * central impulses; the keel, the rudder and the anchor act at their own points, so each one
 * yaws the hull instead of behaving as a pure brake. +Y is up and -Z is forward, so a positive
 * helm command must produce a NEGATIVE Y yaw torque (a starboard turn).
 */

export const RHO_WATER = 1025
export const GRAVITY = 9.81
export const DRAG_CAP = 0.85
export const ARENA_PUSH_SCALE = 0.6
export const KEEL_OSWALD = 0.7
export const KEEL_STALL_DEG = 24
export const KEEL_HEEL_EXP = 2.5
export const KEEL_CROSSFLOW_CD = 1.1
export const KEEL_DEPTH_RATIO = 0.8
export const CLR_BLEND_SPEED = 3
export const RUDDER_CL_SLOPE = 2
export const RUDDER_CL_MAX = 1.05
export const RUDDER_STALL_DEG = 35
export const RUDDER_AR = 1.8
export const RUDDER_OSWALD = 0.8
export const RUDDER_CD0 = 0.03
export const RUDDER_DEPTH_RATIO = 0.85
export const RUDDER_LEVER_RATIO = 0.45
export const ANCHOR_LEVER = 0.45
export const ANCHOR_SCOPE_FACTOR = 0.78
export const ANCHOR_SCOPE_MIN = 8.5
export const ANCHOR_SCOPE_MAX = 24
export const ANCHOR_CATENARY_REACH = 0.9
export const ANCHOR_CATENARY_SOFT = 0.25
export const ANCHOR_KINETIC_RATIO = 0.55
export const ANCHOR_DRAG_WALK_SPEED = 1.5

export function applyHydrodynamics(
  hull: HullState,
  config: ShipConfig,
  input: HelmInput,
  scenario: ScenarioSpec,
  meanWaterVel: Vec3,
  dt: number,
  out: StepOutput,
  telemetry: Telemetry,
): void {
  const basis = basisFromQuat(hull.quat)
  let forward = vec3(-basis.z.x, 0, -basis.z.z)
  if (lengthSqVec3(forward) < 0.000001) {
    forward = vec3(0, 0, -1)
  } else {
    forward = normalizeVec3(forward)
  }
  let right = vec3(basis.x.x, 0, basis.x.z)
  if (lengthSqVec3(right) < 0.000001) {
    right = vec3(1, 0, 0)
  } else {
    right = normalizeVec3(right)
  }

  const speedScale = Math.max(config.travel_speed_scale, 0.25)
  const invScale = 1 / speedScale
  const subm = clamp(telemetry.submergedFraction, 0, 1)
  const vRelWorld = vec3(
    hull.vel.x - meanWaterVel.x,
    hull.vel.y - meanWaterVel.y,
    hull.vel.z - meanWaterVel.z,
  )
  const vRel = scaleVec3(vRelWorld, invScale)
  const vFwdWorld = dotVec3(vRelWorld, forward)
  const vFwd = dotVec3(vRel, forward)

  // 1. Surge drag: linear + quadratic skin resistance plus the `Fr^6` wave-making wall.
  const froude = Math.abs(vFwd) / Math.sqrt(GRAVITY * Math.max(config.hull_length, 4))
  const waveDrag = config.wave_drag_coeff * config.mass * GRAVITY * froude ** 6
  const waveDragSigned = waveDrag * (vFwd >= 0 ? 1 : -1)
  let surgeForce = config.surge_drag_lin * vFwd
  surgeForce += config.surge_drag_quad * vFwd * Math.abs(vFwd)
  surgeForce += waveDragSigned
  surgeForce *= speedScale
  const surgeLimit = DRAG_CAP * config.mass * Math.abs(vFwdWorld)
  const surgeImpulse = clamp(-surgeForce * subm * dt, -surgeLimit, surgeLimit)
  addScaledVec3InPlace(out.centralImpulse, forward, surgeImpulse)

  // 2. Low-AR keel hydrofoil at the deep, speed-blended centre of lateral resistance. Local -Z
  // is forward, so a forward-shifted CLR sits at a negative local z and weathervanes the hull.
  const clrBlend = clamp(vFwd / CLR_BLEND_SPEED, -1, 1)
  const clrZ = -config.clr_forward_frac * config.hull_length * clrBlend
  const keelOffset = basisMulVec3(basis, vec3(0, -KEEL_DEPTH_RATIO * config.hull_draft, clrZ))
  telemetry.clrWorld = addVec3(hull.pos, keelOffset)
  const vKeelWorld = addVec3(vRelWorld, crossVec3(hull.angVel, keelOffset))
  const vKeel = addVec3(vRel, crossVec3(hull.angVel, keelOffset))
  const vkFwd = dotVec3(vKeel, forward)
  const vkLat = dotVec3(vKeel, right)
  const vkSpeed = Math.sqrt(vkFwd * vkFwd + vkLat * vkLat)
  let fKeelFwd = 0
  let fKeelLat = 0
  if (subm > 0 && vkSpeed > 0.0001) {
    const beta = Math.atan2(vkLat, Math.max(Math.abs(vkFwd), 0.4))
    const stallRad = degToRad(KEEL_STALL_DEG)
    let cl = config.keel_cl_slope * beta
    if (Math.abs(beta) > stallRad) {
      cl = sign(beta) * config.keel_cl_slope * stallRad * 0.6
    }
    const heel = Math.atan2(-basis.x.y, Math.max(basis.y.y, 0.05))
    const kh = clamp(Math.abs(Math.cos(heel)) ** KEEL_HEEL_EXP, 0.45, 1)
    const qLat = 0.5 * RHO_WATER * config.keel_lat_area * vkSpeed * vkSpeed * subm
    const lift = qLat * cl * kh
    const di = qLat * ((cl * cl) / (Math.PI * KEEL_OSWALD * config.keel_ar_eff)) * kh
    let dc = 0.5 * RHO_WATER * config.keel_lat_area * KEEL_CROSSFLOW_CD * vkLat
    dc *= Math.abs(vkLat) * kh * subm
    fKeelLat = (-lift * Math.cos(beta) - dc - di * (vkLat / vkSpeed)) * speedScale
    fKeelFwd = lift * Math.sin(beta) * clamp(vkFwd / 0.4, -1, 1)
    fKeelFwd -= di * (vkFwd / vkSpeed)
    fKeelFwd *= speedScale
  }
  const vkWorldFwd = dotVec3(vKeelWorld, forward)
  const vkWorldLat = dotVec3(vKeelWorld, right)
  const latLimit = DRAG_CAP * config.mass * Math.abs(vkWorldLat)
  const fwdLimit = DRAG_CAP * config.mass * Math.max(Math.abs(vkWorldFwd), 0.5)
  const keelLatImp = clamp(fKeelLat * dt, -latLimit, latLimit)
  const keelFwdImp = clamp(fKeelFwd * dt, -fwdLimit, fwdLimit)
  const keelImp = vec3(
    forward.x * keelFwdImp + right.x * keelLatImp,
    forward.y * keelFwdImp + right.y * keelLatImp,
    forward.z * keelFwdImp + right.z * keelLatImp,
  )
  out.addPointImpulse(keelImp, scaleVec3(keelOffset, invScale))
  telemetry.keelForceWorld = scaleVec3(keelImp, 1 / Math.max(dt, 0.000001))

  // 3. Arena boundary push: a spring that keeps every run inside the arena.
  const flatRadius = Math.sqrt(hull.pos.x * hull.pos.x + hull.pos.z * hull.pos.z)
  if (flatRadius > scenario.arenaRadius) {
    const inward = vec3(-hull.pos.x / flatRadius, 0, -hull.pos.z / flatRadius)
    const overshoot = flatRadius - scenario.arenaRadius
    addScaledVec3InPlace(
      out.centralImpulse,
      inward,
      overshoot * config.mass * ARENA_PUSH_SCALE * dt,
    )
  }

  // 4. Rudder as a real fin at (0, -0.85 T, +0.45 L): soft stall, induced drag, a continuous
  // sternway reversal, half flow straightening and a non-reversing sculling floor.
  const helmAngle = input.helm * degToRad(config.rudder_max_deg)
  const rudderStep = degToRad(config.rudder_rate_deg) * dt
  telemetry.rudderAngleRad = moveToward(telemetry.rudderAngleRad, helmAngle, rudderStep)
  const leverZ = RUDDER_LEVER_RATIO * config.hull_length
  const rudderLocal = vec3(0, -RUDDER_DEPTH_RATIO * config.hull_draft, leverZ)
  const rudderOffset = basisMulVec3(basis, rudderLocal)
  const vRudderWorld = addVec3(vRelWorld, crossVec3(hull.angVel, rudderOffset))
  const vRudder = addVec3(vRel, crossVec3(hull.angVel, rudderOffset))
  const vRFwd = dotVec3(vRudder, forward)
  const vRLat = dotVec3(vRudder, right)
  const vRSq = vRFwd * vRFwd + vRLat * vRLat
  const vRSpeed = Math.sqrt(vRSq)
  const rev = clamp(1 + 4 * vRFwd, -1, 1)
  let aoa = rev * telemetry.rudderAngleRad
  aoa += 0.5 * Math.atan2(vRLat, Math.max(Math.abs(vRFwd), config.min_steer_flow))
  const stallR = degToRad(RUDDER_STALL_DEG)
  let clR = clamp(RUDDER_CL_SLOPE * aoa, -RUDDER_CL_MAX, RUDDER_CL_MAX)
  if (Math.abs(aoa) > stallR) {
    clR = sign(aoa) * Math.min(Math.abs(clR), RUDDER_CL_SLOPE * stallR * 0.6)
  }
  const scullCl = clamp(RUDDER_CL_SLOPE * telemetry.rudderAngleRad, -RUDDER_CL_MAX, RUDDER_CL_MAX)
  // The scull floor lives only in the lift dynamic pressure; drag keeps the true water speed.
  const flowSq = config.min_steer_flow * config.min_steer_flow
  const qRLat = 0.5 * RHO_WATER * config.rudder_area * vRSq
  const qRScull = 0.5 * RHO_WATER * config.rudder_area * Math.max(flowSq - vRSq, 0)
  // A progressive assist gives the rudder authority on lighter air reaches.
  // Use the rate-limited angle so small helm inputs stay smooth. Taper the
  // assist out of stronger winds where the hull already turns readily.
  const hardOver =
    Math.abs(telemetry.rudderAngleRad) / Math.max(0.01, degToRad(config.rudder_max_deg))
  const assist = 1 + 1.15 * hardOver * clamp((24 - telemetry.trueWindSpeedKnots) / 5, 0, 1)
  const fRLat = -(assist * qRLat * clR + qRScull * scullCl) * speedScale
  const cdR = RUDDER_CD0 + (clR * clR) / (Math.PI * RUDDER_OSWALD * RUDDER_AR)
  let fRDrag = 0.5 * RHO_WATER * config.rudder_area * vRSpeed * vRFwd * cdR
  fRDrag *= speedScale
  const dragCapR = DRAG_CAP * config.mass * Math.abs(dotVec3(vRudderWorld, forward))
  const rDragImp = clamp(-fRDrag * dt, -dragCapR, dragCapR)
  const rudderImp = vec3(
    right.x * (fRLat * dt) + forward.x * rDragImp,
    right.y * (fRLat * dt) + forward.y * rDragImp,
    right.z * (fRLat * dt) + forward.z * rDragImp,
  )
  out.addPointImpulse(rudderImp, scaleVec3(rudderOffset, invScale))
  telemetry.rudderForceWorld = scaleVec3(rudderImp, 1 / Math.max(dt, 0.000001))
  telemetry.rudderWorld = addVec3(hull.pos, rudderOffset)

  // 5. Anchor: catenary take-up inside the scope, a seabed hold limit past it, and a kinetic
  // drag state that walks the anchor across the seabed once the hold limit is exceeded.
  const wasDown = telemetry.anchorDown
  const anchorArm = basisMulVec3(basis, vec3(0, 0, -ANCHOR_LEVER * config.hull_length))
  const bowWorld = addVec3(hull.pos, anchorArm)
  if (input.anchor && !wasDown) {
    telemetry.anchorWorldPos = vec3(bowWorld.x, 0, bowWorld.z)
  }
  telemetry.anchorDown = input.anchor
  if (!input.anchor) {
    telemetry.anchorTension = 0
    telemetry.anchorDragging = false
    return
  }

  const scope = clamp(config.hull_length * ANCHOR_SCOPE_FACTOR, ANCHOR_SCOPE_MIN, ANCHOR_SCOPE_MAX)
  const toAnchor = vec3(
    telemetry.anchorWorldPos.x - bowWorld.x,
    0,
    telemetry.anchorWorldPos.z - bowWorld.z,
  )
  const distance = lengthVec3(toAnchor)
  telemetry.anchorTension = 0
  telemetry.anchorDragging = false
  const softStart = scope * ANCHOR_CATENARY_REACH
  if (distance > softStart && distance > 0.0001) {
    const pullDir = scaleVec3(toAnchor, 1 / distance)
    const bowVel = addVec3(scaleVec3(hull.vel, invScale), crossVec3(hull.angVel, anchorArm))
    const closing = dotVec3(bowVel, pullDir)
    const u = distance - softStart
    const uSoft = Math.max(scope - softStart, 0.5)
    let stiffnessTerm = 0
    if (distance <= scope) {
      stiffnessTerm = config.anchor_stiffness * ANCHOR_CATENARY_SOFT * u
    } else {
      const stiffSpan = ANCHOR_CATENARY_SOFT * uSoft + (distance - scope)
      stiffnessTerm = config.anchor_stiffness * stiffSpan
    }
    let tension = (stiffnessTerm - config.anchor_damping * closing) * speedScale
    const holdLimit = config.anchor_hold_factor * config.mass * GRAVITY * speedScale
    if (tension > holdLimit) {
      tension = holdLimit * ANCHOR_KINETIC_RATIO
      telemetry.anchorDragging = true
      const walkStep = Math.min(ANCHOR_DRAG_WALK_SPEED * dt, distance)
      telemetry.anchorWorldPos.x -= pullDir.x * walkStep
      telemetry.anchorWorldPos.z -= pullDir.z * walkStep
    }
    tension = Math.max(tension, 0)
    out.addPointImpulse(scaleVec3(pullDir, tension * dt), scaleVec3(anchorArm, invScale))
    telemetry.anchorTension = tension
  }

  const anchorLimit = DRAG_CAP * config.mass * Math.abs(vFwdWorld)
  let anchorDrag = config.anchor_drag * vFwdWorld * dt
  anchorDrag = clamp(anchorDrag, -anchorLimit, anchorLimit)
  addScaledVec3InPlace(out.centralImpulse, forward, -anchorDrag)
}
