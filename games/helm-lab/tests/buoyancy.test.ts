import { describe, expect, test } from 'bun:test'
import {
  applyBuoyancy,
  buildProbes,
  DAMPING_CAP,
  effectiveGm,
  probeXScale,
} from '../src/sim/buoyancy.ts'
import { basisFromQuat, crossVec3, lengthVec3, quatFromAxisAngle, vec3 } from '../src/sim/math.ts'
import { createScenarioSpec } from '../src/sim/scenarios.ts'
import {
  applyConfigDict,
  createShipConfig,
  HullState,
  type ProbeState,
  type ScenarioSpec,
  type ShipConfig,
  StepOutput,
  Telemetry,
  WaveSample,
} from '../src/sim/types.ts'
import { buildParams } from '../src/sim/waves.ts'
import { getPresetConfig } from '../src/sim.ts'

/**
 * Port of `games/helm-lab/tests/pure/test_buoyancy.gd`: probe layout and designer GM, calibrated
 * flat-water rest, damping clamps on extreme steps, angle-shaped righting torque, speed-scaled
 * yaw damping, gunport clearance, the bow-slam peak, and the sandbar squat / grounding / tide.
 */

const DT = 1 / 60
const UP = vec3(0, 1, 0)

function near(actual: number, expected: number, eps: number, label: string): void {
  expect(
    Math.abs(actual - expected),
    `${label} (got ${actual} expected ${expected})`,
  ).toBeLessThanOrEqual(eps)
}

function at<T>(items: readonly T[], index: number, label: string): T {
  const value = items[index]
  if (value === undefined) throw new Error(`${label}: missing index ${index}`)
  return value
}

function config(): ShipConfig {
  const cfg = createShipConfig()
  applyConfigDict(cfg, { preset: 'sloop' })
  return cfg
}

function step(
  cfg: ShipConfig,
  hull: HullState,
  probes: ProbeState[],
  telemetry: Telemetry,
  seaState: number,
  dt: number,
): StepOutput {
  const out = new StepOutput()
  const sample = new WaveSample()
  applyBuoyancy(hull, cfg, probes, 0, buildParams(seaState), dt, out, sample, telemetry)
  return out
}

/** One buoyancy step with the sandbar scenario in play, returning the mean water velocity. */
function scenarioStep(
  cfg: ShipConfig,
  hull: HullState,
  probes: ProbeState[],
  telemetry: Telemetry,
  out: StepOutput,
  spec: ScenarioSpec,
): { x: number; y: number; z: number } {
  const sample = new WaveSample()
  return applyBuoyancy(hull, cfg, probes, 0, buildParams(0), DT, out, sample, telemetry, spec)
}

function totalUpImpulse(out: StepOutput): number {
  let total = 0
  for (let i = 0; i < out.pointCount; i++) {
    total += out.pointImpulses[i]?.y ?? 0
  }
  return total
}

describe('helm-lab buoyancy', () => {
  test('eight probes sum to unit weight with the calibrated designer GM', () => {
    const cfg = config()
    const probes = buildProbes(cfg)
    expect(probes.length, 'a hull has eight buoyancy probes').toBe(8)
    let weightSum = 0
    let bowCount = 0
    for (const probe of probes) {
      weightSum += probe.weight
      if (probe.isBow) bowCount += 1
    }
    near(weightSum, 1, 0.00001, 'probe weights sum to one')
    expect(bowCount, 'the two bow probes flag bow slam').toBe(2)
    near(at(probes, 0, 'probes').localPos.y, -cfg.rest_depth, 0.000001, 'probe depth is rest draft')
    near(
      at(probes, 0, 'probes').localPos.z,
      -0.44 * cfg.hull_length,
      0.000001,
      'probe 0 sits on the bow',
    )
    const xScale = probeXScale(cfg)
    expect(xScale > 0.5 && xScale < 0.9, 'sloop probe x-scale lands inside a sane band').toBe(true)
    near(
      at(probes, 0, 'probes').localPos.x,
      -0.22 * cfg.hull_beam * xScale,
      0.000001,
      'probe 0 sits to port',
    )
    near(
      at(probes, 1, 'probes').localPos.x,
      0.22 * cfg.hull_beam * xScale,
      0.000001,
      'probe 1 sits to starboard',
    )
    near(
      at(probes, 2, 'probes').localPos.x,
      -0.34 * cfg.hull_beam * xScale,
      0.000001,
      'probe 2 sits on the port midship',
    )
    near(
      at(probes, 6, 'probes').localPos.x,
      -0.26 * cfg.hull_beam * xScale,
      0.000001,
      'probe 6 sits on the port stern',
    )
    near(
      at(probes, 7, 'probes').localPos.z,
      0.42 * cfg.hull_length,
      0.000001,
      'probe 7 sits on the stern',
    )
  })

  test('flat water at rest exactly balances gravity', () => {
    const cfg = config()
    const probes = buildProbes(cfg)
    const hull = new HullState()
    const telemetry = new Telemetry()
    const out = step(cfg, hull, probes, telemetry, 0, DT)
    expect(out.pointCount, 'all eight probes push at rest').toBe(8)
    const totalForce = totalUpImpulse(out) / DT
    near(totalForce, cfg.mass * 9.81, 0.5, 'flat-water buoyancy exactly balances gravity')
    near(telemetry.submergedFraction, 1, 0.000001, 'every probe is submerged at rest')
  })

  test('heave damping never exceeds its 0.85 momentum cap', () => {
    const cfg = config()
    const probes = buildProbes(cfg)
    const hull = new HullState()
    hull.vel = vec3(0, -200, 0)
    const telemetry = new Telemetry()
    const dt = 2
    const out = step(cfg, hull, probes, telemetry, 0, dt)
    const buoyancyImpulse = cfg.mass * 9.81 * dt
    const dampingImpulse = totalUpImpulse(out) - buoyancyImpulse
    const cap = DAMPING_CAP * cfg.mass * 200
    expect(dampingImpulse, 'downward probe motion is damped upward').toBeGreaterThan(0)
    expect(
      Math.abs(dampingImpulse),
      'heave damping never exceeds its 0.85 cap',
    ).toBeLessThanOrEqual(cap + 0.01)
    expect(Math.abs(dampingImpulse), 'heave damping cannot reverse the probe').toBeLessThan(
      cfg.mass * 200,
    )
  })

  test('angular damping respects the 0.85 cap on all three axes', () => {
    const cfg = config()
    const probes = buildProbes(cfg)
    const hull = new HullState()
    hull.angVel = vec3(100, 100, 100)
    const telemetry = new Telemetry()
    const dt = 10
    const out = step(cfg, hull, probes, telemetry, 0, dt)
    expect(out.torqueImpulse.x, 'pitch damping opposes a nose-up rate').toBeLessThan(0)
    expect(out.torqueImpulse.y, 'yaw damping opposes a starboard rate').toBeLessThan(0)
    expect(out.torqueImpulse.z, 'roll damping opposes a starboard rate').toBeLessThan(0)
    expect(
      Math.abs(out.torqueImpulse.x),
      'pitch damping respects the 0.85 cap',
    ).toBeLessThanOrEqual(DAMPING_CAP * cfg.inertia_x * 100 + 0.01)
    expect(Math.abs(out.torqueImpulse.y), 'yaw damping respects the 0.85 cap').toBeLessThanOrEqual(
      DAMPING_CAP * cfg.inertia_y * 100 + 0.01,
    )
    expect(Math.abs(out.torqueImpulse.z), 'roll damping respects the 0.85 cap').toBeLessThanOrEqual(
      DAMPING_CAP * cfg.inertia_z * 100 + 0.01,
    )
  })

  test('righting torque follows up x UP with the smooth GZ taper', () => {
    const cfg = config()
    const probes = buildProbes(cfg)
    const hull = new HullState()
    // Godot's Vector3.BACK is +Z, so this is a pure roll about the forward axis.
    hull.quat = quatFromAxisAngle(vec3(0, 0, 1), 0.3)
    const telemetry = new Telemetry()
    const dt = DT
    const out = step(cfg, hull, probes, telemetry, 0, dt)
    const basis = basisFromQuat(hull.quat)
    expect(basis.y.y, 'a 0.3 rad heel stays inside the smooth GZ guard band').toBeGreaterThan(0.9)
    const gzShape = 0.65 + 0.35 * Math.cos(0.3)
    const expected = crossVec3(basis.y, UP)
    const scale = cfg.righting_stiffness * gzShape * dt
    near(out.torqueImpulse.x, expected.x * scale, 0.001, 'righting torque x follows up cross UP')
    near(out.torqueImpulse.y, expected.y * scale, 0.001, 'righting torque y follows up cross UP')
    near(out.torqueImpulse.z, expected.z * scale, 0.001, 'righting torque z follows up cross UP')
    expect(lengthVec3(expected) > 0, 'a heeled hull receives a righting torque').toBe(true)
  })

  test('effective GM matches the 1.0 / 0.9 / 0.8 preset calibration', () => {
    const designerGm: Record<string, number> = { sloop: 1.0, brigantine: 0.9, galleon: 0.8 }
    for (const [id, target] of Object.entries(designerGm)) {
      const cfg = getPresetConfig(id as 'sloop' | 'brigantine' | 'galleon')
      const gm = effectiveGm(cfg)
      near(gm, target, 0.03, `effective GM matches ${id}`)
      const xScale = probeXScale(cfg)
      expect(xScale > 0.1 && xScale <= 1, `probe x-scale stays inside its clamp for ${id}`).toBe(
        true,
      )
      const probes = buildProbes(cfg)
      const telemetry = new Telemetry()
      step(cfg, new HullState(), probes, telemetry, 0, DT)
      near(telemetry.gmEffective, gm, 0.000001, `telemetry GM matches for ${id}`)
    }
  })

  test('yaw damping scales 0.35x at rest, plus gunport clearance', () => {
    const cfg = config()
    const probes = buildProbes(cfg)
    const slowYaw = yawTorque(cfg, probes, vec3(0, 0, 0))
    const fastYaw = yawTorque(cfg, probes, vec3(0, 0, -4))
    expect(slowYaw, 'yaw damping opposes a turn rate at rest').toBeLessThan(0)
    expect(fastYaw, 'yaw damping opposes a turn rate under way').toBeLessThan(0)
    expect(Math.abs(fastYaw), 'speed-scaled yaw damping stays below the 0.85 cap').toBeLessThan(
      DAMPING_CAP * cfg.inertia_y * 0.4,
    )
    near(
      Math.abs(slowYaw),
      0.35 * Math.abs(fastYaw),
      0.01,
      'zero-speed yaw damping is 0.35x the four-metres-per-second value',
    )

    const restHull = new HullState()
    const restTelemetry = new Telemetry()
    step(cfg, restHull, probes, restTelemetry, 0, DT)
    expect(
      restTelemetry.gunportClearance,
      'flat-water rest keeps the gunports clear',
    ).toBeGreaterThan(0.3)
    const heeledHull = new HullState()
    heeledHull.quat = quatFromAxisAngle(vec3(0, 0, 1), 0.4)
    const heeledTelemetry = new Telemetry()
    step(cfg, heeledHull, probes, heeledTelemetry, 0, DT)
    expect(
      heeledTelemetry.gunportClearance,
      'a 0.4 rad heel dips the leeward gunports toward the water',
    ).toBeLessThan(restTelemetry.gunportClearance - 0.2)
  })

  test('a fast bow entry records the slam peak, a dry hull does not', () => {
    const cfg = config()
    const probes = buildProbes(cfg)
    const hull = new HullState()
    const telemetry = new Telemetry()
    const out = new StepOutput()
    const sample = new WaveSample()
    hull.pos = vec3(0, 1, 0)
    applyBuoyancy(hull, cfg, probes, 0, buildParams(0), DT, out, sample, telemetry)
    near(telemetry.bowSlamImpact, 0, 0, 'a dry hull records no bow slam')
    out.reset()
    hull.pos = vec3(0, 0.2, 0)
    hull.vel = vec3(0, -5, 0)
    applyBuoyancy(hull, cfg, probes, 0, buildParams(0), DT, out, sample, telemetry)
    expect(telemetry.bowSlamImpact, 'a fast bow entry records the slam peak').toBeGreaterThan(2)
  })

  test('the sandbar squats, grounds and reports under-keel clearance', () => {
    const cfg = config()
    const spec = createScenarioSpec('sandbar')
    near(spec.currentSpeedMs, 0.65, 0.000001, 'the sandbar runs a 0.65 m/s flood tide')
    const bar = spec.shoals.find((shoal) => shoal.id === 'east-bar')
    expect(bar !== undefined, 'the sandbar scenario charts the east bar').toBe(true)
    if (!bar) throw new Error('missing east bar')
    near(bar.crestDepth, 1.28, 0.000001, 'the east bar crest sits at 1.28 m')
    near(cfg.hull_draft, 1.15, 0.000001, 'the sloop draws 1.15 m')

    const probes = buildProbes(cfg)
    const telemetry = new Telemetry()
    const out = new StepOutput()
    const restHull = new HullState()
    const restWater = scenarioStep(cfg, restHull, probes, telemetry, out, spec)
    expect(telemetry.aground, 'a sloop at rest over the bar is still afloat').toBe(false)
    expect(telemetry.ukc > 0.08 && telemetry.ukc < 0.2, 'static UKC is a sliver of water').toBe(
      true,
    )
    near(telemetry.ukc, 0.13, 0.01, 'the bar leaves ~0.13 m of under-keel clearance')
    expect(restWater.x, 'the beam tide reaches the probes as an eastward current').toBeGreaterThan(
      0.5,
    )

    const fastHull = new HullState()
    fastHull.vel = vec3(0, 0, -4.11)
    out.reset()
    scenarioStep(cfg, fastHull, probes, telemetry, out, spec)
    expect(out.centralImpulse.y, 'eight knots over the bar squats the hull down').toBeLessThan(-100)
    near(telemetry.ukc, 0.13, 0.01, 'squat is an impulse, not an instant sinkage')

    const groundHull = new HullState()
    groundHull.pos = vec3(0, -0.25, 0)
    groundHull.vel = vec3(0, 0, -2)
    out.reset()
    scenarioStep(cfg, groundHull, probes, telemetry, out, spec)
    expect(telemetry.aground, 'a keel sunk to -1.40 m grounds on the 1.28 m bar').toBe(true)
    expect(telemetry.ukc, 'grounding reports negative under-keel clearance').toBeLessThan(0)
    near(telemetry.ukc, -0.12, 0.02, 'UKC matches the sunk keel over the crest')
    let groundImpulseY = 0
    let groundImpulseZ = 0
    for (let i = 0; i < out.pointCount; i++) {
      groundImpulseY += out.pointImpulses[i]?.y ?? 0
      groundImpulseZ += out.pointImpulses[i]?.z ?? 0
    }
    expect(groundImpulseY, 'the seabed pushes back up on the grounded keel').toBeGreaterThan(0)
    expect(groundImpulseZ, 'soft-sand friction opposes the forward (-Z) slide').toBeGreaterThan(0)
  })
})

function yawTorque(
  cfg: ShipConfig,
  probes: ProbeState[],
  vel: { x: number; y: number; z: number },
) {
  const hull = new HullState()
  hull.angVel = vec3(0, 0.4, 0)
  hull.vel = vel
  const out = step(cfg, hull, probes, new Telemetry(), 0, DT)
  return out.torqueImpulse.y
}
