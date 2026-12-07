import {
  addScaledVec3InPlace,
  basisFromQuat,
  clamp,
  clampInt,
  lengthSqVec3,
  normalizeVec3,
  smoothstep,
  vec3,
} from './math.ts'
import type { HelmInput, HullState, ShipConfig, StepOutput, Telemetry, Vec3 } from './types.ts'

/**
 * Pure-tier auxiliary sweep rowing, crew stamina, effort tiers and low-speed oar pivot.
 *
 * Effort tiers:
 * - 0 (OFF): crew rests; stamina recovers (1.25x bonus when anchored or cleanly sailing).
 * - 1 (STEADY): sustainable cruise, 0 drain while fresh; below 25% stamina output drops to 60%
 *   ("blown crew") and regen crawls at 0.6x.
 * - 2 (HARD): sprint pull that drains crew stamina in ~6-12 s. Hitting 0 enters WINDED until
 *   stamina reaches 0.25.
 *
 * Blade-speed physics: thrust tapers linearly to zero at the oar sweep speed cap. Luffing
 * canvas in a real headwind fights the oars (up to 55% loss).
 */

export const EFFORT_OFF = 0
export const EFFORT_STEADY = 1
export const EFFORT_HARD = 2

export const STROKE_HZ_STEADY = 0.8
export const STROKE_HZ_HARD = 1.18
export const STROKE_PULSE_AMP = 0.28
export const WINDED_CLEAR_STAMINA = 0.25
export const WINDED_THRUST_SCALE = 0.6
export const WINDED_STEADY_REGEN_SCALE = 0.6
export const STEADY_PIVOT_SCALE = 0.6
export const REST_REGEN_BONUS = 1.25
export const HEADWIND_SAIL_PENALTY = 0.55
export const PIVOT_FADE_SPAN_MS = 1.5
export const SAIL_REST_MIN_HOIST = 0.5
export const SAIL_REST_MIN_EFFICIENCY = 0.5

export function applyRowing(
  hull: HullState,
  config: ShipConfig,
  input: HelmInput,
  meanWaterVel: Vec3,
  dt: number,
  out: StepOutput,
  telemetry: Telemetry,
): void {
  telemetry.rowStrokePulse = false
  telemetry.rowForceWorld = vec3()
  telemetry.rowSailDragPenalty = 0

  const requested = clampInt(input.rowEffort, EFFORT_OFF, EFFORT_HARD)
  // Fast idle exit: one branch when the crew is rested and oars are shipped, keeping every
  // non-rowing scenario and benchmark path bit-identical with negligible overhead.
  if (
    requested === EFFORT_OFF &&
    telemetry.rowEffort === EFFORT_OFF &&
    telemetry.rowStamina >= 1 &&
    !telemetry.rowWinded
  ) {
    return
  }

  // Backing canvas or riding at anchor occupies the crew and ships the oars.
  let gated = requested
  if (input.back || telemetry.anchorDown) gated = EFFORT_OFF

  // Exhaustion hysteresis: hitting 0 stamina locks out HARD until 25% recovered.
  if (telemetry.rowWinded && telemetry.rowStamina >= WINDED_CLEAR_STAMINA) {
    telemetry.rowWinded = false
  }

  let effective = gated
  if (effective === EFFORT_HARD && telemetry.rowWinded) effective = EFFORT_STEADY

  // Update stamina state machine (deterministic fixed-dt arithmetic).
  if (effective === EFFORT_HARD) {
    telemetry.rowStamina = Math.max(0, telemetry.rowStamina - config.row_stamina_drain * dt)
    if (telemetry.rowStamina <= 0) {
      telemetry.rowStamina = 0
      telemetry.rowWinded = true
      effective = EFFORT_STEADY
    }
  } else if (effective === EFFORT_STEADY) {
    // Symmetric recovery below 25%: a crew that eased off early climbs back to the winded
    // threshold at exactly the crawl rate, so bottoming out is never the better play.
    if (telemetry.rowStamina < WINDED_CLEAR_STAMINA) {
      const crawlRegen = config.row_stamina_regen * WINDED_STEADY_REGEN_SCALE
      telemetry.rowStamina = Math.min(WINDED_CLEAR_STAMINA, telemetry.rowStamina + crawlRegen * dt)
      if (telemetry.rowWinded && telemetry.rowStamina >= WINDED_CLEAR_STAMINA) {
        telemetry.rowWinded = false
      }
    }
  } else {
    let regenMult = 1
    // Clean sailing rest needs drawing canvas: sitting in irons with luffing, auto-trimmed
    // cloth is not a restful ride, so it earns no bonus.
    const sailingRest =
      telemetry.sailHoist >= SAIL_REST_MIN_HOIST &&
      telemetry.sailEfficiency >= SAIL_REST_MIN_EFFICIENCY &&
      telemetry.sailLuff < 0.35
    if (telemetry.anchorDown || sailingRest) regenMult = REST_REGEN_BONUS
    telemetry.rowStamina = Math.min(
      1,
      telemetry.rowStamina + config.row_stamina_regen * regenMult * dt,
    )
    if (telemetry.rowWinded && telemetry.rowStamina >= WINDED_CLEAR_STAMINA) {
      telemetry.rowWinded = false
    }
  }

  // Entering from OFF fires the catch immediately, so the first pull gives feedback on entry.
  const wasOff = telemetry.rowEffort === EFFORT_OFF
  telemetry.rowEffort = effective
  if (effective === EFFORT_OFF) return

  // Advance rhythmic stroke phase; the wrap edge signals a single-tick catch pulse for audio/FX.
  const strokeHz = effective === EFFORT_HARD ? STROKE_HZ_HARD : STROKE_HZ_STEADY
  if (wasOff) {
    telemetry.rowStrokePhase = 0
    telemetry.rowStrokePulse = true
  } else {
    let nextPhase = telemetry.rowStrokePhase + strokeHz * dt
    if (nextPhase >= 1) {
      nextPhase -= Math.floor(nextPhase)
      telemetry.rowStrokePulse = true
    }
    telemetry.rowStrokePhase = nextPhase
  }
  const pulse = 1 + STROKE_PULSE_AMP * Math.sin(Math.PI * 2 * telemetry.rowStrokePhase)

  const basis = basisFromQuat(hull.quat)
  let forward = vec3(-basis.z.x, 0, -basis.z.z)
  if (lengthSqVec3(forward) < 0.000001) {
    forward = vec3(0, 0, -1)
  } else {
    forward = normalizeVec3(forward)
  }

  const speedScale = Math.max(config.travel_speed_scale, 0.25)
  const invScale = 1 / speedScale
  const vWaterWorld = vec3(
    hull.vel.x - meanWaterVel.x,
    hull.vel.y - meanWaterVel.y,
    hull.vel.z - meanWaterVel.z,
  )
  const vFwdNautical =
    (vWaterWorld.x * forward.x + vWaterWorld.y * forward.y + vWaterWorld.z * forward.z) * invScale
  const stwNautical =
    Math.sqrt(vWaterWorld.x * vWaterWorld.x + vWaterWorld.z * vWaterWorld.z) * invScale

  // Luffing canvas in real headwind fights the oars; dead calm and drawing close-hauled canvas
  // incur zero penalty.
  const windFactor = smoothstep(2, 12, telemetry.apparentWindSpeedKnots)
  const sailPenalty = HEADWIND_SAIL_PENALTY * telemetry.sailHoist * telemetry.sailLuff * windFactor
  telemetry.rowSailDragPenalty = clamp(sailPenalty, 0, HEADWIND_SAIL_PENALTY)
  const sailFactor = 1 - telemetry.rowSailDragPenalty

  let effortThrustMult = 1
  let effortSpeedMult = 1
  let pivotScale = STEADY_PIVOT_SCALE
  if (effective === EFFORT_HARD) {
    effortThrustMult = config.row_sprint_mult
    effortSpeedMult = 0.5 + 0.5 * config.row_sprint_mult
    pivotScale = 1
  } else if (telemetry.rowWinded) {
    effortThrustMult = WINDED_THRUST_SCALE
    effortSpeedMult = 0.78
    pivotScale = STEADY_PIVOT_SCALE * WINDED_THRUST_SCALE
  }

  const uMaxNautical = Math.max(config.row_speed_ms * effortSpeedMult, 0.2)
  const slip = clamp(1 - Math.max(vFwdNautical, 0) / uMaxNautical, 0, 1)
  // Dry oars make no bite: zero wet probes mean zero thrust and zero pivot authority.
  let submScale = 0
  if (telemetry.submergedFraction > 0) {
    submScale = clamp(telemetry.submergedFraction * 2, 0.25, 1)
  }
  const thrustWorld =
    config.row_thrust * effortThrustMult * speedScale * sailFactor * slip * submScale * pulse
  if (thrustWorld > 0) {
    const forceWorld = vec3(
      forward.x * thrustWorld,
      forward.y * thrustWorld,
      forward.z * thrustWorld,
    )
    addScaledVec3InPlace(out.centralImpulse, forceWorld, dt)
    telemetry.rowForceWorld = forceWorld
  }

  // Low-speed asymmetric oar pivot (backing one bank, pulling the other): positive helm is a
  // starboard turn = NEGATIVE Y yaw torque in the +Y up / -Z forward frame.
  if (Math.abs(input.helm) > 0.01 && config.row_pivot_torque > 0) {
    const fade =
      1 -
      smoothstep(
        config.row_pivot_speed_ms,
        config.row_pivot_speed_ms + PIVOT_FADE_SPAN_MS,
        stwNautical,
      )
    if (fade > 0.001) {
      const yawTorque = -config.row_pivot_torque * input.helm * pivotScale * fade
      out.torqueImpulse.y += yawTorque * submScale * dt
    }
  }
}
