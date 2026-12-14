import { applyBuoyancy, buildProbes, effectiveGm } from './buoyancy.ts'
import { velocityAt } from './currents.ts'
import { applyHydrodynamics } from './hydrodynamics.ts'
import {
  basisFromQuat,
  basisMulVec3,
  clamp,
  dotVec3,
  fposmod,
  lengthVec3,
  lerp,
  quatFromAxisAngle,
  radToDeg,
  rotateVec3ByQuat,
  scaleVec3,
  snapped,
  subVec3,
  vec3,
} from './math.ts'
import { applyRowing } from './rowing.ts'
import { applySails, windShadowFactor, windToDir } from './sails.ts'
import { depthAt } from './seabed.ts'
import type { ShipConfig, Vec3 } from './types.ts'
import {
  applyConfigDict,
  createShipConfig,
  type HelmInput,
  HullState,
  MS_TO_KNOTS,
  type ProbeState,
  type ScenarioSpec,
  StepOutput,
  shipConfigToDict,
  Telemetry,
  WaveSample,
} from './types.ts'
import { buildParams, effectiveSeaState, wrapTime } from './waves.ts'
import { Weather } from './weather.ts'

/**
 * Pure deterministic sailing simulation.
 *
 * The physics tier owns the rigid hull and feeds its state in every tick; this class decides the
 * buoyancy, sail, keel and anchor impulses, and publishes telemetry for the view, HUD and
 * benchmarks. Waves use a short loop. Weather samples the full simulation clock and seed,
 * so a fixed input sequence always replays identically.
 */

export const SCENARIO_IDS = [
  'open-sea',
  'upwind-tack',
  'squall-waves',
  'cove-lee',
  'sandbar',
] as const
export const PRESET_IDS = ['sloop', 'brigantine', 'galleon'] as const
export const BOW_SLAM_COUNT_THRESHOLD = 1
export const ROLL_RATE_BLEND = 12

export class HelmSim {
  seed: number
  readonly weather: Weather
  tick = 0
  elapsed = 0
  config: ShipConfig
  scenario: ScenarioSpec
  probes: ProbeState[]
  telemetry: Telemetry
  hull: HullState

  waveParams: Float64Array = new Float64Array()
  private cachedWaveSeaState = -1000
  private cachedGmEffective = 0
  private stepOutput: StepOutput
  private waveSample: WaveSample

  constructor(seed: number, scenario: ScenarioSpec, config: ShipConfig) {
    this.seed = seed
    this.weather = new Weather(seed, scenario)
    this.scenario = scenario
    this.config = createShipConfig()
    applyConfigDict(this.config, config)
    this.cachedGmEffective = effectiveGm(this.config)
    this.probes = buildProbes(this.config)
    this.telemetry = new Telemetry()
    this.hull = new HullState()
    this.stepOutput = new StepOutput()
    this.waveSample = new WaveSample()
    this.telemetry.sailHoist = clamp(scenario.initialHoist, 0, 1)
    this.telemetry.autoTrim = true
    this.telemetry.seaState = effectiveSeaState(scenario.seaState, this.config.sea_state_override)
    this.refreshWaveParams(this.telemetry.seaState)

    const spawnQuat = quatFromAxisAngle(vec3(0, 1, 0), scenario.spawnYaw)
    const forward = rotateVec3ByQuat(vec3(0, 0, -1), spawnQuat)
    this.primeHull(scenario.spawnPos, spawnQuat, scaleVec3(forward, scenario.initialSpeedMs))
  }

  primeHull(pos: Vec3, quat: { x: number; y: number; z: number; w: number }, vel: Vec3): void {
    this.hull.pos.x = pos.x
    this.hull.pos.y = pos.y
    this.hull.pos.z = pos.z
    this.hull.quat.x = quat.x
    this.hull.quat.y = quat.y
    this.hull.quat.z = quat.z
    this.hull.quat.w = quat.w
    this.hull.vel.x = vel.x
    this.hull.vel.y = vel.y
    this.hull.vel.z = vel.z
    this.hull.angVel.x = 0
    this.hull.angVel.y = 0
    this.hull.angVel.z = 0
    this.hull.isSleeping = false
    this.refreshWind()
    this.telemetry.pointOfSail = this.telemetry.sailHoist < 0.06 ? 'FURLED' : 'BEAM'
    this.refreshTideTelemetry()
  }

  refreshWind(): void {
    let baseWind = this.scenario.windSpeedMs
    if (this.config.wind_speed_override >= 0) baseWind = this.config.wind_speed_override
    const air = this.weather.sample(
      this.hull.pos.x,
      this.hull.pos.z,
      this.elapsed,
      this.weather.local,
    )
    const windDir = windToDir(air.windToDeg)
    const shadow = windShadowFactor(this.hull.pos, windDir, this.scenario.islands)
    const trueSpeed = baseWind * shadow * air.windScale
    const trueTo = vec3(windDir.x * trueSpeed, 0, windDir.z * trueSpeed)
    // Match applySails(): horizontal hull motion is scaled into the nautical frame before it is
    // subtracted from the true wind, so a spawned hull reports the same apparent wind.
    const invScale = 1 / Math.max(this.config.travel_speed_scale, 0.25)
    const appTo = vec3(
      trueTo.x - this.hull.vel.x * invScale,
      0,
      trueTo.z - this.hull.vel.z * invScale,
    )
    const appSpeed = lengthVec3(appTo)
    const basis = basisFromQuat(this.hull.quat)
    const forward = basisMulVec3(basis, vec3(0, 0, -1))
    const right = basis.x
    const trueFrom = trueSpeed > 0.05 ? vec3(-windDir.x, 0, -windDir.z) : vec3()
    const appFrom =
      appSpeed > 0.05 ? vec3(-appTo.x / appSpeed, -appTo.y / appSpeed, -appTo.z / appSpeed) : vec3()
    this.telemetry.trueWindTo = trueTo
    this.telemetry.apparentWindTo = appTo
    this.telemetry.trueWindSpeedKnots = trueSpeed * MS_TO_KNOTS
    this.telemetry.apparentWindSpeedKnots = appSpeed * MS_TO_KNOTS
    this.telemetry.trueWindRelDeg = radToDeg(
      Math.atan2(dotVec3(trueFrom, right), dotVec3(trueFrom, forward)),
    )
    this.telemetry.apparentWindRelDeg = radToDeg(
      Math.atan2(dotVec3(appFrom, right), dotVec3(appFrom, forward)),
    )
    this.telemetry.windShadowFactor = shadow
    this.telemetry.speedMs = lengthVec3(this.hull.vel)
    this.telemetry.speedKnots = this.telemetry.speedMs * MS_TO_KNOTS
    this.telemetry.headingDeg = fposmod(radToDeg(Math.atan2(forward.x, -forward.z)), 360)
  }

  /**
   * Re-reads the water frame and the charted seabed at the hull's current position, so a hull
   * that has just spawned or been re-placed already reports its true speed through water and
   * under-keel clearance before the first tick.
   */
  private refreshTideTelemetry(): void {
    const waterVel = velocityAt(this.hull.pos.x, this.hull.pos.z, this.scenario)
    this.telemetry.stwKnots = lengthVec3(subVec3(this.hull.vel, waterVel)) * MS_TO_KNOTS
    this.telemetry.ukc =
      depthAt(this.hull.pos.x, this.hull.pos.z, this.scenario) - this.config.hull_draft
  }

  applyConfig(tuningDict: object): void {
    applyConfigDict(this.config, tuningDict)
    this.cachedGmEffective = effectiveGm(this.config)
    this.probes = buildProbes(this.config)
    this.refreshWaveParams(
      effectiveSeaState(this.scenario.seaState, this.config.sea_state_override),
    )
  }

  /** Rebuilds the packed wave table only when the effective sea state moved. */
  private refreshWaveParams(seaState: number): void {
    if (Math.abs(seaState - this.cachedWaveSeaState) > 0.0001 || this.waveParams.length === 0) {
      this.waveParams = buildParams(seaState)
      this.cachedWaveSeaState = seaState
    }
  }

  /** Advances one physics tick. Returns a reused output object (do not retain it). */
  computeStep(hullState: HullState, helmInput: HelmInput, dt: number): StepOutput {
    this.tick += 1
    this.elapsed += dt
    this.hull.copyFrom(hullState)

    const out = this.stepOutput
    out.reset()
    this.telemetry.bowSlamImpact = 0

    const wrappedT = wrapTime(this.elapsed)
    const seaState = effectiveSeaState(this.scenario.seaState, this.config.sea_state_override)
    this.telemetry.seaState = seaState
    this.refreshWaveParams(seaState)

    const meanWaterVel = applyBuoyancy(
      this.hull,
      this.config,
      this.probes,
      wrappedT,
      this.waveParams,
      dt,
      out,
      this.waveSample,
      this.telemetry,
      this.scenario,
      this.cachedGmEffective,
    )
    applyHydrodynamics(
      this.hull,
      this.config,
      helmInput,
      this.scenario,
      meanWaterVel,
      dt,
      out,
      this.telemetry,
    )
    const air = this.weather.sample(
      this.hull.pos.x,
      this.hull.pos.z,
      this.elapsed,
      this.weather.local,
    )
    applySails(
      this.hull,
      this.config,
      helmInput,
      this.scenario,
      this.elapsed,
      dt,
      out,
      this.telemetry,
      air,
    )
    applyRowing(this.hull, this.config, helmInput, meanWaterVel, dt, out, this.telemetry)

    if (this.telemetry.bowSlamImpact > BOW_SLAM_COUNT_THRESHOLD) {
      this.telemetry.bowSlamCount += 1
    }
    return out
  }

  /** Called after the solver has applied this tick's impulses, with dt = one physics tick. */
  updatePostSolverTelemetry(post: HullState, dt: number): void {
    this.captureSolvedHull(post)
    const basis = basisFromQuat(post.quat)
    const forward = basisMulVec3(basis, vec3(0, 0, -1))
    const right = basisMulVec3(basis, vec3(1, 0, 0))
    const up = basisMulVec3(basis, vec3(0, 1, 0))
    const speed = lengthVec3(post.vel)
    this.telemetry.speedMs = speed
    this.telemetry.speedKnots = speed * MS_TO_KNOTS
    this.telemetry.headingDeg = fposmod(radToDeg(Math.atan2(forward.x, -forward.z)), 360)
    this.telemetry.heelDeg = radToDeg(Math.atan2(-right.y, up.y))
    this.telemetry.pitchDeg = radToDeg(Math.asin(clamp(forward.y, -1, 1)))
    // Hydrodynamics act in the moving water frame, so everything the hull feels is measured
    // against the local tide: speed through water is SOG minus the current, and leeway is the
    // keel-slip angle through the water.
    const current = velocityAt(post.pos.x, post.pos.z, this.scenario)
    const vWater = subVec3(post.vel, current)
    this.telemetry.stwKnots = lengthVec3(vWater) * MS_TO_KNOTS
    const vFwd = dotVec3(vWater, forward)
    const vLat = dotVec3(vWater, right)
    this.telemetry.leewayDeg = radToDeg(Math.atan2(vLat, Math.abs(vFwd) + 0.35))
    const rollTarget = radToDeg(dotVec3(post.angVel, forward))
    const blend = clamp(dt * ROLL_RATE_BLEND, 0, 1)
    this.telemetry.rollRateDegS = lerp(this.telemetry.rollRateDegS, rollTarget, blend)
    this.telemetry.maxSpeedKnots = Math.max(this.telemetry.maxSpeedKnots, this.telemetry.speedKnots)
    this.telemetry.maxHeelDeg = Math.max(
      this.telemetry.maxHeelDeg,
      Math.abs(this.telemetry.heelDeg),
    )
  }

  /** Copies the body's final transform in so `pos` is not one integration behind. */
  captureSolvedHull(post: HullState): void {
    this.hull.copyFrom(post)
  }

  serialize(): Record<string, unknown> {
    const posValues = [
      snapped(this.hull.pos.x, 0.001),
      snapped(this.hull.pos.y, 0.001),
      snapped(this.hull.pos.z, 0.001),
    ]
    const velValues = [
      snapped(this.hull.vel.x, 0.001),
      snapped(this.hull.vel.y, 0.001),
      snapped(this.hull.vel.z, 0.001),
    ]
    return {
      tick: this.tick,
      elapsed: snapped(this.elapsed, 0.0001),
      scenario: this.scenario.id,
      preset: this.config.preset,
      pos: posValues,
      vel: velValues,
      speedKn: snapped(this.telemetry.speedKnots, 0.01),
      stwKn: snapped(this.telemetry.stwKnots, 0.01),
      maxSpeedKn: snapped(this.telemetry.maxSpeedKnots, 0.01),
      headingDeg: snapped(this.telemetry.headingDeg, 0.1),
      heelDeg: snapped(this.telemetry.heelDeg, 0.1),
      maxHeelDeg: snapped(this.telemetry.maxHeelDeg, 0.1),
      rollRateDegS: snapped(this.telemetry.rollRateDegS, 0.1),
      pitchDeg: snapped(this.telemetry.pitchDeg, 0.1),
      leewayDeg: snapped(this.telemetry.leewayDeg, 0.1),
      sailHoist: snapped(this.telemetry.sailHoist, 0.001),
      yardAngleDeg: snapped(radToDeg(this.telemetry.yardAngleRad), 0.1),
      sailEfficiency: snapped(this.telemetry.sailEfficiency, 0.001),
      sailLuff: snapped(this.telemetry.sailLuff, 0.001),
      pointOfSail: this.telemetry.pointOfSail,
      windShadow: snapped(this.telemetry.windShadowFactor, 0.001),
      trueWindKn: snapped(this.telemetry.trueWindSpeedKnots, 0.01),
      appWindKn: snapped(this.telemetry.apparentWindSpeedKnots, 0.01),
      anchorDown: this.telemetry.anchorDown,
      anchorDragging: this.telemetry.anchorDragging,
      sailBacked: this.telemetry.sailBacked,
      gunportClearance: snapped(this.telemetry.gunportClearance, 0.01),
      bowSlamCount: this.telemetry.bowSlamCount,
      seaState: snapped(this.telemetry.seaState, 0.01),
      ukc: snapped(this.telemetry.ukc, 0.01),
      aground: this.telemetry.aground,
      rowEffort: this.telemetry.rowEffort,
      rowStamina: snapped(this.telemetry.rowStamina, 0.001),
      rowWinded: this.telemetry.rowWinded,
    }
  }
}

export function createHelmSim(seed: number, scenario: ScenarioSpec, config: ShipConfig): HelmSim {
  return new HelmSim(seed, scenario, config)
}

export { shipConfigToDict }
