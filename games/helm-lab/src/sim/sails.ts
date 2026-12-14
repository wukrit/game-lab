import {
  addVec3,
  basisFromQuat,
  basisMulVec3,
  clamp,
  degToRad,
  dotVec3,
  lengthSqVec3,
  lengthVec3,
  lerp,
  moveToward,
  normalizeVec3,
  radToDeg,
  sign,
  smoothstep,
  vec3,
} from './math.ts'
import type {
  HelmInput,
  HullState,
  IslandSpec,
  ScenarioSpec,
  ShipConfig,
  StepOutput,
  Telemetry,
  Vec3,
} from './types.ts'
import { MS_TO_KNOTS } from './types.ts'
import { gustFactor, type WeatherSample } from './weather.ts'

export { gustFactor }

/**
 * Apparent-wind sails, per-rig polar drive/side coefficients and yard trim.
 *
 * One wind convention only: a horizontal `windTo` vector points WHERE THE WIND BLOWS TOWARD.
 * The model consumes clear-air gusts, island lee attenuation, apparent wind over the hull's own
 * velocity, a per-preset no-go/peak/run polar, square-rigged yard trim, backed sails and a
 * physical CE-CLR weather helm produced by the leeward side force at the sail centre of effort.
 */

export const AIR_DENSITY = 1.225
export const SHADOW_MIN = 0.28
export const SHADOW_RANGE = 5
export const SHADOW_INNER = 0.35
export const IRONS_DEG = 18

/** Compass bearing (0 = -Z North, 90 = +X East) converted to the direction wind blows toward. */
export function windToDir(windToDeg: number): Vec3 {
  const radians = degToRad(windToDeg)
  return vec3(Math.sin(radians), 0, -Math.cos(radians))
}

/** Minimum smooth-step wind shadow across every island lee, down to SHADOW_MIN. */
export function windShadowFactor(
  hullPos: Vec3,
  windDir: Vec3,
  islands: readonly IslandSpec[],
): number {
  const flatWind = vec3(windDir.x, 0, windDir.z)
  const windLength = lengthVec3(flatWind)
  if (windLength < 0.00001) return 1
  const direction = vec3(flatWind.x / windLength, 0, flatWind.z / windLength)
  let factor = 1
  for (const island of islands) {
    if (island.radius <= 0.5) continue
    const delta = vec3(hullPos.x - island.pos.x, 0, hullPos.z - island.pos.z)
    const downwind = dotVec3(delta, direction)
    const rangeLimit = island.radius * SHADOW_RANGE
    if (downwind <= 0 || downwind >= rangeLimit) continue
    const lateralVec = vec3(delta.x - direction.x * downwind, 0, delta.z - direction.z * downwind)
    const lateral = lengthVec3(lateralVec)
    const width = island.radius * (1.15 - 0.35 * (downwind / rangeLimit))
    if (width <= 0) continue
    const edge = smoothstep(width * SHADOW_INNER, width, lateral)
    // Fade in across the island and out over the last two radii. Cutting
    // straight from 28% to full wind here used to throw the helm sideways.
    const shelter =
      smoothstep(0, island.radius, downwind) *
      (1 - smoothstep(island.radius * 3, rangeLimit, downwind))
    factor = Math.min(factor, lerp(1, SHADOW_MIN, (1 - edge) * shelter))
  }
  return factor
}

/** Drive coefficient from the apparent-wind angle off the bow, in degrees. */
export function polarDrive(
  awaDeg: number,
  noGoDeg: number,
  peakAwaDeg = 110,
  peakDrive = 1.12,
  runFactor = 0.85,
): number {
  const awa = clamp(awaDeg, 0, 180)
  const noGo = Math.max(noGoDeg, IRONS_DEG + 0.5)
  if (awa < IRONS_DEG) return -0.12
  if (awa < noGo) return lerp(-0.12, 0, smoothstep(IRONS_DEG, noGo, awa))
  if (awa < peakAwaDeg) {
    const ramp = clamp((awa - noGo) / Math.max(peakAwaDeg - noGo, 1), 0, 1)
    return peakDrive * (1 - (1 - ramp) ** 4)
  }
  const runT = smoothstep(peakAwaDeg, 180, awa)
  return lerp(peakDrive, peakDrive * runFactor, runT)
}

/** Heeling side coefficient: peaks around a beam reach, falls away on a dead run. */
export function polarSide(absAwaDeg: number, noGoDeg: number): number {
  const awa = clamp(absAwaDeg, 0, 180)
  const noGo = Math.max(noGoDeg, IRONS_DEG + 0.5)
  if (awa < IRONS_DEG) return 0
  if (awa < noGo) return lerp(0, 0.55, smoothstep(IRONS_DEG, noGo, awa))
  if (awa < 90) return lerp(0.55, 0.85, smoothstep(noGo, 90, awa))
  if (awa < 135) return lerp(0.85, 0.4, smoothstep(90, 135, awa))
  return lerp(0.4, 0, smoothstep(135, 180, awa))
}

/** Luff indicator: 1.0 in irons, fading out once the sails draw again. */
export function luffFactor(absAwaDeg: number, noGoDeg: number): number {
  const awa = clamp(absAwaDeg, 0, 180)
  const noGo = Math.max(noGoDeg, IRONS_DEG + 0.5)
  if (awa < IRONS_DEG) return 1
  if (awa < noGo) return lerp(1, 0.35, smoothstep(IRONS_DEG, noGo, awa))
  if (awa < noGo + 25) return lerp(0.35, 0, smoothstep(noGo, noGo + 25, awa))
  return 0
}

/** Square-rigged yard angle: square (0) on a dead run, braced to trimMax close-hauled. */
export function optimalYardAngle(awaRad: number, trimMaxRad: number): number {
  const awaDeg = Math.abs(radToDeg(awaRad))
  const brace = 1 - smoothstep(60, 180, awaDeg)
  return -sign(awaRad) * trimMaxRad * brace
}

/** How well the current yard angle matches the optimal one. */
export function trimEfficiency(yardAngleRad: number, optimalYardAngleRad: number): number {
  const alignment = Math.cos(yardAngleRad - optimalYardAngleRad)
  return clamp(alignment, 0.15, 1) ** 1.6
}

/** Signed heel about the hull's forward axis: positive when the mast tips to starboard. */
export function heelRad(basis: { x: Vec3; y: Vec3 }): number {
  return Math.atan2(-basis.x.y, basis.y.y)
}

export function applySails(
  hull: HullState,
  config: ShipConfig,
  input: HelmInput,
  scenario: ScenarioSpec,
  elapsed: number,
  dt: number,
  out: StepOutput,
  telemetry: Telemetry,
  weather?: WeatherSample,
): void {
  const basis = basisFromQuat(hull.quat)
  const hullForward = vec3(-basis.z.x, -basis.z.y, -basis.z.z)
  const hullRight = basis.x
  let forward = vec3(hullForward.x, 0, hullForward.z)
  if (lengthSqVec3(forward) < 0.000001) {
    forward = vec3(0, 0, -1)
  } else {
    forward = normalizeVec3(forward)
  }
  let right = vec3(hullRight.x, 0, hullRight.z)
  if (lengthSqVec3(right) < 0.000001) {
    right = vec3(1, 0, 0)
  } else {
    right = normalizeVec3(right)
  }

  const speedScale = Math.max(config.travel_speed_scale, 0.25)
  const invScale = 1 / speedScale
  let baseWind = scenario.windSpeedMs
  if (config.wind_speed_override >= 0) baseWind = config.wind_speed_override
  const windDir = windToDir(weather?.windToDeg ?? scenario.windToDeg)
  const shadow = windShadowFactor(hull.pos, windDir, scenario.islands)
  const trueSpeed = baseWind * (weather?.windScale ?? gustFactor(elapsed)) * shadow
  const trueTo = vec3(windDir.x * trueSpeed, 0, windDir.z * trueSpeed)
  const appTo = vec3(trueTo.x - hull.vel.x * invScale, 0, trueTo.z - hull.vel.z * invScale)
  const appSpeed = lengthVec3(appTo)
  let appFrom = vec3()
  if (appSpeed > 0.05) {
    appFrom = vec3(-appTo.x / appSpeed, -appTo.y / appSpeed, -appTo.z / appSpeed)
  }
  const awaRad = Math.atan2(dotVec3(appFrom, hullRight), dotVec3(appFrom, hullForward))
  const awaDeg = Math.abs(radToDeg(awaRad))
  const noGo = config.no_go_deg

  let trueFrom = vec3()
  if (trueSpeed > 0.05) trueFrom = vec3(-windDir.x, 0, -windDir.z)
  const trueRel = Math.atan2(dotVec3(trueFrom, hullRight), dotVec3(trueFrom, hullForward))

  telemetry.trueWindTo = trueTo
  telemetry.apparentWindTo = appTo
  telemetry.trueWindSpeedKnots = trueSpeed * MS_TO_KNOTS
  telemetry.apparentWindSpeedKnots = appSpeed * MS_TO_KNOTS
  telemetry.trueWindRelDeg = radToDeg(trueRel)
  telemetry.apparentWindRelDeg = radToDeg(awaRad)
  telemetry.windShadowFactor = shadow

  const maxTrim = degToRad(config.sail_trim_max_deg)
  const optimalYard = optimalYardAngle(awaRad, maxTrim)
  if (input.hoistTarget >= 0) {
    telemetry.sailHoist = clamp(input.hoistTarget, 0, 1)
  } else {
    const hoistDelta = input.hoistAxis * config.hoist_rate * dt
    telemetry.sailHoist = clamp(telemetry.sailHoist + hoistDelta, 0, 1)
  }
  const trimRate = degToRad(config.trim_rate_deg)
  if (input.back) {
    const backStep = trimRate * dt
    telemetry.yardAngleRad = moveToward(telemetry.yardAngleRad, -optimalYard, backStep)
    telemetry.yardAngleRad = clamp(telemetry.yardAngleRad, -maxTrim, maxTrim)
  } else if (input.autoTrim) {
    const autoStep = trimRate * dt
    telemetry.yardAngleRad = moveToward(telemetry.yardAngleRad, optimalYard, autoStep)
  } else {
    const manualYard = telemetry.yardAngleRad + input.trimAxis * trimRate * dt
    telemetry.yardAngleRad = clamp(manualYard, -maxTrim, maxTrim)
  }
  telemetry.autoTrim = input.autoTrim
  telemetry.optimalYardAngleRad = optimalYard

  // Backed sails ("taken aback"): the explicit astern command, or a manual trim left far off
  // the optimal yard, puts the canvas aback into a flat-plate braking state.
  let backed = 0
  if (input.back || !input.autoTrim) {
    const mismatchDeg = radToDeg(Math.abs(telemetry.yardAngleRad - optimalYard))
    backed = smoothstep(40, 70, mismatchDeg)
  }
  telemetry.sailBacked = backed > 0.5

  const efficiency = trimEfficiency(telemetry.yardAngleRad, optimalYard)
  const heel = heelRad(basis)
  const cosHeel = Math.max(Math.cos(heel), 0)
  const heelFactor = clamp(cosHeel * cosHeel, 0.12, 1)
  const drive = polarDrive(
    awaDeg,
    noGo,
    config.polar_peak_awa_deg,
    config.polar_peak_drive,
    config.polar_run_factor,
  )
  const side = polarSide(awaDeg, noGo)
  telemetry.sailLuff = luffFactor(awaDeg, noGo)
  telemetry.sailEfficiency = efficiency
  telemetry.sailBillow = telemetry.sailHoist * efficiency * heelFactor

  let sailPressure = 0.5 * AIR_DENSITY * config.sail_area * appSpeed * appSpeed
  sailPressure *= telemetry.sailHoist * heelFactor

  // Backed canvas reverses drive against the water-relative surge, clamped at 0.25 of a metre
  // per second astern so a ship already running backwards cannot be accelerated without limit.
  const vFwd = dotVec3(hull.vel, forward) * invScale
  // Keep a satisfying reach in the lighter trades. Spare the helm the extra
  // sideways kick from the top end of a gust without suppressing acceleration.
  const lift = 1 + 0.49 * (1 - smoothstep(7.9, 11, baseWind))
  const driveEff = lerp(drive * efficiency * lift, -0.45 * clamp(vFwd / 1, -0.25, 1), backed)
  const sideEff = side * lerp(efficiency, 0.5, backed) * (1 - 0.33 * smoothstep(9, 16, appSpeed))

  let driveForce = vec3()
  let sideForce = vec3()
  if (telemetry.sailHoist > 0 && appSpeed > 0.05) {
    let leeward = 1
    if (dotVec3(appTo, hullRight) < 0) leeward = -1
    driveForce = vec3(
      forward.x * (sailPressure * driveEff * speedScale),
      forward.y * (sailPressure * driveEff * speedScale),
      forward.z * (sailPressure * driveEff * speedScale),
    )
    sideForce = vec3(
      right.x * (leeward * sailPressure * sideEff * speedScale),
      right.y * (leeward * sailPressure * sideEff * speedScale),
      right.z * (leeward * sailPressure * sideEff * speedScale),
    )
  }
  const force = addVec3(driveForce, sideForce)
  // Reefing lowers the centre of effort with the hoist; backed canvas shifts it forward of the
  // CoM so the leeward side force swings the bow downwind (the heaving-to moment).
  const ceH = config.sail_ce_height * (0.7 + 0.3 * telemetry.sailHoist)
  const ceZEff = lerp(config.sail_ce_z, -0.18 * config.hull_length, backed)
  const ceOffset = basisMulVec3(basis, vec3(0, ceH, ceZEff))
  // Drive stays on the vertical centreline (bow-down pitch only, no parasitic heeled-mast yaw);
  // scaling lever arms by invScale keeps pitch, heel and weather-helm torques invariant under
  // travel_speed_scale while horizontal linear acceleration scales cleanly by speedScale.
  if (lengthSqVec3(driveForce) > 0) {
    out.addPointImpulse(
      vec3(driveForce.x * dt, driveForce.y * dt, driveForce.z * dt),
      vec3(0, ceH * 0.35 * invScale, 0),
    )
  }
  if (lengthSqVec3(sideForce) > 0) {
    out.addPointImpulse(
      vec3(sideForce.x * dt, sideForce.y * dt, sideForce.z * dt),
      vec3(ceOffset.x * invScale, ceOffset.y * invScale, ceOffset.z * invScale),
    )
  }
  telemetry.sailForceWorld = force
  telemetry.sailCeWorld = addVec3(hull.pos, ceOffset)

  let point = 'RUN'
  if (telemetry.anchorDown) {
    point = 'ANCHOR'
  } else if (telemetry.sailHoist < 0.06) {
    point = 'FURLED'
  } else if (backed > 0.5) {
    if (Math.sqrt(hull.vel.x * hull.vel.x + hull.vel.z * hull.vel.z) * invScale < 1.5) {
      point = 'HOVE TO'
    } else {
      point = 'BACKED'
    }
  } else if (awaDeg < noGo) {
    point = 'IRONS'
  } else if (awaDeg < 70) {
    point = 'CLOSE'
  } else if (awaDeg < 110) {
    point = 'BEAM'
  } else if (awaDeg < 152) {
    point = 'BROAD'
  }
  telemetry.pointOfSail = point

  const hoist = telemetry.sailHoist
  if (hoist < 0.06) {
    telemetry.reefStage = 'FURLED'
  } else if (hoist < 0.45) {
    telemetry.reefStage = 'REEFED'
  } else if (hoist <= 0.75) {
    telemetry.reefStage = 'FIGHTING'
  } else {
    telemetry.reefStage = 'FULL'
  }
}
