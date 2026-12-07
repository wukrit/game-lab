import { describe, expect, test } from 'bun:test'
import { HelmSim } from '../src/sim/helm-sim.ts'
import { applyHydrodynamics } from '../src/sim/hydrodynamics.ts'
import { copyVec3, crossVec3, lengthVec3, scaleVec3, vec3 } from '../src/sim/math.ts'
import { applySails } from '../src/sim/sails.ts'
import { createScenarioSpec } from '../src/sim/scenarios.ts'
import {
  applyConfigDict,
  createShipConfig,
  HelmInput,
  HullState,
  type ScenarioSpec,
  type ShipConfig,
  StepOutput,
  Telemetry,
} from '../src/sim/types.ts'

/**
 * Port of `games/helm-lab/tests/pure/test_hydro.gd`: helm sign through the net yaw of every
 * point impulse, the surge drag cap, the `Fr^6` wave-making wall, keel crossflow, continuous
 * rudder/scull authority, the bow-tether anchor and the moving-water-frame current drag.
 */

const DT = 1 / 60
/** Enough ticks for the 85 deg/s rudder to reach full lock before a reading is taken. */
const SETTLE_TICKS = 40
const SWEEP_STEP = 0.05
const SWEEP_MIN = -0.5
const SWEEP_MAX = 0.5
/** Net yaw must not jump between neighbouring sweep speeds (a sign flip would break this). */
const SWEEP_MAX_STEP_YAW = 10

function near(actual: number, expected: number, eps: number, label: string): void {
  expect(
    Math.abs(actual - expected),
    `${label} (got ${actual} expected ${expected})`,
  ).toBeLessThanOrEqual(eps)
}

function config(): ShipConfig {
  const cfg = createShipConfig()
  applyConfigDict(cfg, { preset: 'sloop' })
  return cfg
}

/** Total Y yaw impulse of a step: central torque plus every point impulse's lever arm. */
function netYaw(out: StepOutput): number {
  let yaw = out.torqueImpulse.y
  for (let i = 0; i < out.pointCount; i++) {
    const offset = out.pointOffsets[i]
    const impulse = out.pointImpulses[i]
    if (!offset || !impulse) continue
    yaw += offset.z * impulse.x - offset.x * impulse.z
  }
  return yaw
}

/** Net yaw from one isolated hydrodynamics step at a fixed velocity, rudder at full lock. */
function settledYaw(
  cfg: ShipConfig,
  spec: ScenarioSpec,
  vel: { x: number; y: number; z: number },
  helm: number,
): number {
  const hull = new HullState()
  hull.vel = copyVec3(vec3(), vel)
  const input = new HelmInput()
  input.setValues(helm, 0, -1, 0, true, false)
  const telemetry = new Telemetry()
  telemetry.submergedFraction = 1
  const out = new StepOutput()
  for (let i = 0; i < SETTLE_TICKS; i++) {
    out.reset()
    applyHydrodynamics(hull, cfg, input, spec, vec3(), DT, out, telemetry)
  }
  return netYaw(out)
}

/** Surge impulse along the bow for one isolated hydrodynamics step. */
function centralForward(
  cfg: ShipConfig,
  spec: ScenarioSpec,
  hull: HullState,
  input: HelmInput,
): number {
  const telemetry = new Telemetry()
  telemetry.submergedFraction = 1
  const out = new StepOutput()
  applyHydrodynamics(hull, cfg, input, spec, vec3(), DT, out, telemetry)
  return -out.centralImpulse.z
}

function pointTorque(out: StepOutput) {
  let x = 0
  let y = 0
  let z = 0
  for (let i = 0; i < out.pointCount; i++) {
    const offset = out.pointOffsets[i]
    const impulse = out.pointImpulses[i]
    if (!offset || !impulse) continue
    const torque = crossVec3(offset, impulse)
    x += torque.x
    y += torque.y
    z += torque.z
  }
  return vec3(x, y, z)
}

describe('helm-lab hydrodynamics', () => {
  test('starboard helm produces negative Y yaw and port helm positive', () => {
    const cfg = config()
    const spec = createScenarioSpec('open-sea')
    const sim = new HelmSim(1, spec, cfg)
    const hull = new HullState()
    hull.pos = vec3(0, 0, 0)
    hull.quat = { x: 0, y: 0, z: 0, w: 1 }
    hull.vel = vec3(0, 0, -5)
    const input = new HelmInput()
    input.setValues(1, 0, -1, 0, true, false)
    const out = sim.computeStep(hull, input, DT)
    expect(
      sim.telemetry.rudderAngleRad,
      'starboard helm slews the rudder positive',
    ).toBeGreaterThan(0)
    expect(netYaw(out), 'starboard helm produces NEGATIVE Y yaw (a starboard turn)').toBeLessThan(0)

    const portInput = new HelmInput()
    portInput.setValues(-1, 0, -1, 0, true, false)
    const portSim = new HelmSim(1, spec, cfg)
    const portOut = portSim.computeStep(hull, portInput, DT)
    expect(netYaw(portOut), 'port helm produces POSITIVE Y yaw (a port turn)').toBeGreaterThan(0)
  })

  test('surge drag saturates its 0.85 momentum cap at 500 m/s', () => {
    const cfg = config()
    const spec = createScenarioSpec('open-sea')
    const hull = new HullState()
    hull.vel = vec3(0, 0, -500)
    const input = new HelmInput()
    const telemetry = new Telemetry()
    telemetry.submergedFraction = 1
    const out = new StepOutput()
    applyHydrodynamics(hull, cfg, input, spec, vec3(), 2, out, telemetry)
    const cap = 0.85 * cfg.mass * 500
    expect(out.centralImpulse.z, 'surge drag opposes a 500 m/s forward run').toBeGreaterThan(0)
    expect(
      Math.abs(out.centralImpulse.z),
      'surge drag never exceeds its 0.85 momentum cap',
    ).toBeLessThanOrEqual(cap + 1)
    expect(
      Math.abs(out.centralImpulse.z),
      'the extreme drag case saturates the cap',
    ).toBeGreaterThan(cap - 1)
  })

  test('a pure crossflow produces the 0.5 rho A V^2 keel force', () => {
    const cfg = config()
    cfg.travel_speed_scale = 1
    const spec = createScenarioSpec('open-sea')
    const hull = new HullState()
    hull.vel = vec3(1, 0, 0)
    const input = new HelmInput()
    const telemetry = new Telemetry()
    telemetry.submergedFraction = 1
    const out = new StepOutput()
    applyHydrodynamics(hull, cfg, input, spec, vec3(), DT, out, telemetry)
    const keelLat = -telemetry.keelForceWorld.x
    const crossflowFloor = 0.5 * 1025 * cfg.keel_lat_area * 1
    expect(
      keelLat,
      `a 1 m/s crossflow produces at least the 0.5 rho A V^2 keel force (${keelLat} N)`,
    ).toBeGreaterThanOrEqual(crossflowFloor)
    expect(
      telemetry.clrWorld.y,
      'the centre of lateral resistance sits below the centre of mass',
    ).toBeLessThan(hull.pos.y)
  })

  test('a 1 m/s East current pushes a stationary hull with the tide', () => {
    const cfg = config()
    cfg.travel_speed_scale = 1
    const spec = createScenarioSpec('open-sea')
    const hull = new HullState()
    hull.vel = vec3()
    const input = new HelmInput()
    const telemetry = new Telemetry()
    telemetry.submergedFraction = 1
    const out = new StepOutput()
    applyHydrodynamics(hull, cfg, input, spec, vec3(1, 0, 0), DT, out, telemetry)
    expect(
      telemetry.keelForceWorld.x,
      `a stationary hull in a 1 m/s East current is pushed with the tide (${telemetry.keelForceWorld.x} N)`,
    ).toBeGreaterThan(500)
    expect(
      lengthVec3(telemetry.keelForceWorld),
      'the water frame produces a real keel force at zero ground speed',
    ).toBeGreaterThan(0)
  })

  test('rudder yaw is continuous through sternway and the scull has authority', () => {
    const cfg = config()
    const spec = createScenarioSpec('open-sea')
    const forward = vec3(0, 0, -1)
    let prevYaw = 0
    let peakYaw = 0
    const samples = Math.round((SWEEP_MAX - SWEEP_MIN) / SWEEP_STEP) + 1
    for (let i = 0; i < samples; i++) {
      const vFwd = SWEEP_MIN + SWEEP_STEP * i
      const yaw = settledYaw(cfg, spec, scaleVec3(forward, vFwd), 1)
      expect(
        yaw,
        `starboard helm yaws starboard astern or ahead (${vFwd.toFixed(2)} m/s)`,
      ).toBeLessThan(0)
      peakYaw = Math.max(peakYaw, Math.abs(yaw))
      if (i > 0) {
        expect(
          Math.abs(yaw - prevYaw),
          `rudder yaw stays continuous across ${vFwd.toFixed(2)} m/s`,
        ).toBeLessThanOrEqual(SWEEP_MAX_STEP_YAW)
      }
      prevYaw = yaw
    }
    expect(peakYaw, 'the settled rudder fin carries real yaw authority').toBeGreaterThan(50)

    const scullYaw = settledYaw(cfg, spec, vec3(), 1)
    expect(
      scullYaw,
      `a stopped hull sculls to starboard with zero water flow (${scullYaw.toFixed(1)})`,
    ).toBeLessThan(-10)
  })

  test('the Fr^6 hull-speed wall matches 0.4 m g Fr^6', () => {
    const spec = createScenarioSpec('open-sea')
    const withWave = config()
    withWave.travel_speed_scale = 1
    withWave.surge_drag_lin = 0
    withWave.surge_drag_quad = 0
    withWave.wave_drag_coeff = 0.4
    const withoutWave = config()
    withoutWave.travel_speed_scale = 1
    withoutWave.surge_drag_lin = 0
    withoutWave.surge_drag_quad = 0
    withoutWave.wave_drag_coeff = 0
    const hull = new HullState()
    hull.vel = vec3(0, 0, -6)
    const input = new HelmInput()
    const waveSurge = centralForward(withWave, spec, hull, input)
    const bareSurge = centralForward(withoutWave, spec, hull, input)
    near(bareSurge, 0, 0.000001, 'zero wave coefficient means no wave drag')
    const froude = 6 / Math.sqrt(9.81 * Math.max(withWave.hull_length, 4))
    const expected = 0.4 * withWave.mass * 9.81 * froude ** 6 * DT
    near(
      bareSurge - waveSurge,
      expected,
      expected * 0.01,
      'the hull-speed wall matches 0.4 m g Fr^6',
    )
  })

  test('the bow-tether anchor latches, loads, drags and clears', () => {
    const cfg = config()
    cfg.travel_speed_scale = 1
    const dragless = config()
    applyConfigDict(dragless, {
      surge_drag_lin: 0,
      surge_drag_quad: 0,
      keel_lat_area: 0.5,
      travel_speed_scale: 1,
    })
    const spec = createScenarioSpec('open-sea')
    const hull = new HullState()
    const input = new HelmInput()
    const telemetry = new Telemetry()
    telemetry.submergedFraction = 1
    const out = new StepOutput()

    input.setValues(0, 0, -1, 0, true, true)
    applyHydrodynamics(hull, cfg, input, spec, vec3(), DT, out, telemetry)
    expect(telemetry.anchorDown, 'anchor input latches anchorDown').toBe(true)
    const bowAnchor = vec3(0, 0, -0.45 * cfg.hull_length)
    const anchorDistance = lengthVec3({
      x: telemetry.anchorWorldPos.x - bowAnchor.x,
      y: telemetry.anchorWorldPos.y - bowAnchor.y,
      z: telemetry.anchorWorldPos.z - bowAnchor.z,
    })
    near(anchorDistance, 0, 0.001, 'the anchor latches at the bow hawse')
    expect(telemetry.anchorDragging, 'a freshly dropped anchor is not dragging').toBe(false)

    hull.pos = vec3(0, 0, -6)
    hull.vel = vec3()
    out.reset()
    applyHydrodynamics(hull, cfg, input, spec, vec3(), DT, out, telemetry)
    near(telemetry.anchorTension, 0, 0.000001, 'tether stays slack inside the soft catenary')
    expect(telemetry.anchorDragging, 'a slack tether never drags').toBe(false)

    hull.pos = vec3(0, 0, -8)
    out.reset()
    applyHydrodynamics(hull, cfg, input, spec, vec3(), DT, out, telemetry)
    expect(
      telemetry.anchorTension,
      'the soft catenary takes up before the full scope',
    ).toBeGreaterThan(0)
    expect(telemetry.anchorDragging, 'a gently loaded rode still holds the seabed').toBe(false)

    const anchorBefore = copyVec3(vec3(), telemetry.anchorWorldPos)
    hull.pos = vec3(60, 0, 0)
    hull.vel = vec3(0, 0, -8)
    out.reset()
    applyHydrodynamics(hull, dragless, input, spec, vec3(), DT, out, telemetry)
    expect(telemetry.anchorTension, 'the tether loads once past the scope').toBeGreaterThan(1000)
    expect(out.pointCount, 'the tether emits a bow point impulse').toBeGreaterThan(0)
    let foundBow = false
    for (let i = 0; i < out.pointCount; i++) {
      const offset = out.pointOffsets[i]
      const impulse = out.pointImpulses[i]
      if (!offset || !impulse) continue
      if (offset.z < -1) {
        foundBow = true
        expect(impulse.x, 'the tether pulls the bow toward the anchor').toBeLessThan(0)
        const torque = crossVec3(offset, impulse)
        expect(Math.abs(torque.y), 'the bow tether yaws the hull into a clubhaul').toBeGreaterThan(
          0.001,
        )
      }
    }
    expect(foundBow, 'the tether acts at the bow, not the centre of mass').toBe(true)
    expect(
      out.centralImpulse.z,
      'the anchor drag brakes forward surge without the hull drag',
    ).toBeGreaterThan(50)

    const hold = cfg.anchor_hold_factor * cfg.mass * 9.81
    expect(telemetry.anchorDragging, 'tension past the hold limit drags the anchor').toBe(true)
    near(
      telemetry.anchorTension,
      hold * 0.55,
      hold * 0.01,
      'a dragging anchor carries only kinetic drag',
    )
    const bowWorld = vec3(hull.pos.x, hull.pos.y, hull.pos.z - 0.45 * cfg.hull_length)
    const gapBefore = lengthVec3({
      x: anchorBefore.x - bowWorld.x,
      y: anchorBefore.y - bowWorld.y,
      z: anchorBefore.z - bowWorld.z,
    })
    const gapAfter = lengthVec3({
      x: telemetry.anchorWorldPos.x - bowWorld.x,
      y: telemetry.anchorWorldPos.y - bowWorld.y,
      z: telemetry.anchorWorldPos.z - bowWorld.z,
    })
    expect(gapAfter, 'a dragging anchor walks toward the bow').toBeLessThan(gapBefore - 0.001)
    const walked = lengthVec3({
      x: telemetry.anchorWorldPos.x - anchorBefore.x,
      y: telemetry.anchorWorldPos.y - anchorBefore.y,
      z: telemetry.anchorWorldPos.z - anchorBefore.z,
    })
    expect(
      walked > 0.02 && walked < 0.03,
      `the dragged anchor slips one tick of walk speed (${walked.toFixed(4)} m)`,
    ).toBe(true)

    input.setValues(0, 0, -1, 0, true, false)
    out.reset()
    hull.pos = vec3()
    hull.vel = vec3()
    applyHydrodynamics(hull, cfg, input, spec, vec3(), DT, out, telemetry)
    expect(telemetry.anchorDown, 'raising the anchor clears anchorDown').toBe(false)
    near(telemetry.anchorTension, 0, 0.000001, 'a raised anchor has no tension')
    expect(telemetry.anchorDragging, 'a raised anchor is never dragging').toBe(false)
  })

  test('travel_speed_scale keeps drag and rudder authority invariant at S*v', () => {
    const scale = 1.8
    const cfg1 = config()
    cfg1.travel_speed_scale = 1
    const cfgS = config()
    cfgS.travel_speed_scale = scale
    const spec = createScenarioSpec('open-sea')
    const hull1 = new HullState()
    hull1.vel = vec3(0, 0, -5)
    const hullS = new HullState()
    hullS.vel = vec3(0, 0, -5 * scale)
    const input = new HelmInput()
    const surge1 = centralForward(cfg1, spec, hull1, input)
    const surgeS = centralForward(cfgS, spec, hullS, input)
    near(
      surgeS,
      surge1 * scale,
      Math.abs(surge1) * 0.005,
      'travel_speed_scale scales surge drag by S at S*v',
    )
    const yaw1 = settledYaw(cfg1, spec, hull1.vel, 1)
    const yawS = settledYaw(cfgS, spec, hullS.vel, 1)
    near(
      yawS,
      yaw1,
      Math.abs(yaw1) * 0.005,
      'travel_speed_scale leaves rudder yaw authority invariant at S*v',
    )

    const sailIn = new HelmInput()
    sailIn.setValues(0, 0, 1, 0, true, false)
    const out1 = new StepOutput()
    const outS = new StepOutput()
    const tel1 = new Telemetry()
    const telS = new Telemetry()
    applySails(hull1, cfg1, sailIn, spec, 0, DT, out1, tel1)
    applySails(hullS, cfgS, sailIn, spec, 0, DT, outS, telS)
    near(
      telS.sailForceWorld.z,
      tel1.sailForceWorld.z * scale,
      Math.abs(tel1.sailForceWorld.z) * 0.005,
      'travel_speed_scale scales forward sail drive by S at S*v',
    )
    near(
      telS.sailForceWorld.x,
      tel1.sailForceWorld.x * scale,
      Math.abs(tel1.sailForceWorld.x) * 0.005,
      'travel_speed_scale scales lateral sail force by S',
    )
    const torque1 = pointTorque(out1)
    const torqueS = pointTorque(outS)
    near(
      torqueS.z,
      torque1.z,
      Math.abs(torque1.z) * 0.005,
      'travel_speed_scale leaves sail heeling roll torque invariant at S*v',
    )
    near(
      torqueS.y,
      torque1.y,
      Math.abs(torque1.y) * 0.005,
      'travel_speed_scale leaves sail weather-helm yaw torque invariant at S*v',
    )
  })
})
