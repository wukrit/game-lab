import { describe, expect, test } from 'bun:test'
import { HelmSim } from '../src/sim/helm-sim.ts'
import {
  basisFromQuat,
  cloneVec3,
  crossVec3,
  degToRad,
  lengthVec3,
  quatFromAxisAngle,
  vec3,
} from '../src/sim/math.ts'
import {
  applySails,
  gustFactor,
  heelRad,
  luffFactor,
  optimalYardAngle,
  polarDrive,
  polarSide,
  trimEfficiency,
  windShadowFactor,
  windToDir,
} from '../src/sim/sails.ts'
import { createScenarioSpec } from '../src/sim/scenarios.ts'
import {
  applyConfigDict,
  createShipConfig,
  HelmInput,
  HullState,
  IslandSpec,
  type ScenarioSpec,
  type ShipConfig,
  StepOutput,
  Telemetry,
} from '../src/sim/types.ts'

/**
 * Port of `games/helm-lab/tests/pure/test_sails.gd`: the wind-to compass convention, gust
 * variation, island lee attenuation, the per-rig no-go/peak/run polar, dead-run blanketing,
 * yard trim efficiency, backed sails, CE-CLR weather helm and reef stages.
 */

const DT = 1 / 60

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

/** Total Y yaw impulse: central torque plus every point impulse's lever arm. */
function netYaw(out: StepOutput): number {
  let total = out.torqueImpulse.y
  for (let i = 0; i < out.pointCount; i++) {
    const offset = out.pointOffsets[i]
    const impulse = out.pointImpulses[i]
    if (!offset || !impulse) continue
    const torque = crossVec3(offset, impulse)
    total += torque.y
  }
  return total
}

function newSim(spec: ScenarioSpec): HelmSim {
  return new HelmSim(1, spec, config())
}

describe('helm-lab sails', () => {
  test('the wind-to compass convention is one unit vector per bearing', () => {
    const north = windToDir(0)
    near(north.x, 0, 0.000001, '0 deg wind blows toward -Z')
    near(north.z, -1, 0.000001, '0 deg wind blows toward North')
    const east = windToDir(90)
    near(east.x, 1, 0.000001, '90 deg wind blows toward +X East')
    near(east.z, 0, 0.000001, '90 deg wind has no north-south component')
    const south = windToDir(180)
    near(south.z, 1, 0.000001, '180 deg wind blows toward +Z South')
    const west = windToDir(270)
    near(west.x, -1, 0.000001, '270 deg wind blows toward -X West')
    const trade = windToDir(105)
    near(lengthVec3(trade), 1, 0.000001, 'every compass wind vector is unit length')
  })

  test('weather gusts are deterministic and independent of the wave loop', () => {
    near(gustFactor(0), 1, 0.0000001, 'gust starts neutral')
    expect(gustFactor(120)).not.toBeCloseTo(gustFactor(0), 5)
    expect(gustFactor(120, 7)).not.toEqual(gustFactor(120, 8))
    for (let i = 0; i < 41; i++) {
      const gust = gustFactor(i * 3)
      expect(gust >= 0.85 && gust <= 1.15, 'gust stays inside the modelled band').toBe(true)
    }
  })

  test('island lee attenuates downwind, clear elsewhere', () => {
    const island = new IslandSpec()
    island.id = 'test-stack'
    island.pos = vec3()
    island.radius = 10
    island.height = 18
    const east = vec3(1, 0, 0)
    near(
      windShadowFactor(vec3(20, 0, 0), east, [island]),
      0.28,
      0.01,
      'dead centre of the lee is attenuated to 0.28',
    )
    const partial = windShadowFactor(vec3(20, 0, 6), east, [island])
    expect(partial > 0.28 && partial < 1, 'lee edge smoothly blends out of the shadow').toBe(true)
    near(
      windShadowFactor(vec3(20, 0, 40), east, [island]),
      1,
      0.000001,
      'outside the cone there is no shadow',
    )
    near(
      windShadowFactor(vec3(-20, 0, 0), east, [island]),
      1,
      0.000001,
      'upwind of the island there is no shadow',
    )
    near(
      windShadowFactor(vec3(60, 0, 0), east, [island]),
      1,
      0.000001,
      'the lee ends at five island radii',
    )
    const cove = createScenarioSpec('cove-lee')
    const coveWind = windToDir(cove.windToDeg)
    near(
      windShadowFactor(vec3(212, 0, -80), coveWind, cove.islands),
      0.28,
      0.02,
      "cove-lee spawn approach sits inside Twin Stack's shadow",
    )
    near(
      windShadowFactor(cove.spawnPos, coveWind, cove.islands),
      1,
      0.000001,
      'the cove-lee spawn starts in clear air',
    )
  })

  test('the polar drives, heels and luffs by apparent-wind angle', () => {
    near(polarDrive(10, 38), -0.12, 0.000001, 'deep irons back the sails slightly')
    near(polarDrive(38, 38), 0, 0.000001, 'the no-go boundary has no drive')
    expect(polarDrive(45, 38), 'drive appears once clear of the no-go zone').toBeGreaterThan(0)
    near(
      polarDrive(110, 38, 110, 1.12, 0.85),
      1.12,
      0.000001,
      'the per-rig peak angle carries the peak drive',
    )
    expect(
      polarDrive(110, 38, 110, 1.12, 0.85) > polarDrive(60, 38),
      'the peak reach drives harder than close-hauled',
    ).toBe(true)
    expect(
      polarDrive(110, 38, 110, 1.12, 0.85) > polarDrive(170, 38),
      'the peak reach drives harder than a dead run',
    ).toBe(true)
    near(
      polarDrive(180, 38, 110, 1.12, 0.85),
      1.12 * 0.85,
      0.000001,
      'a dead run is blanketed to the run factor',
    )
    near(polarSide(90, 38), 0.85, 0.000001, 'the beam reach has peak heeling force')
    expect(
      polarSide(90, 38) > polarSide(120, 38),
      'heeling force falls once the wind goes aft',
    ).toBe(true)
    expect(polarSide(179, 38), 'a dead run barely heels the ship').toBeLessThan(0.05)
    near(luffFactor(10, 38), 1, 0.000001, 'sails luff fully in irons')
    near(luffFactor(120, 38), 0, 0.000001, 'sails draw cleanly on a broad reach')
  })

  test('yards brace square on a run and fully close-hauled', () => {
    for (const limit of [80, 68, 32]) {
      const maxTrim = degToRad(limit)
      near(optimalYardAngle(Math.PI, maxTrim), 0, 0.001, 'yards are square on a dead run')
      near(
        Math.abs(optimalYardAngle(degToRad(30), maxTrim)),
        maxTrim,
        0.001,
        'yards brace fully close-hauled',
      )
    }
    const port = optimalYardAngle(degToRad(40), degToRad(80))
    const starboard = optimalYardAngle(degToRad(-40), degToRad(80))
    expect(port * starboard, 'yards brace to opposite sides on opposite tacks').toBeLessThan(0)
    near(trimEfficiency(0.4, 0.4), 1, 0.000001, 'perfect trim is full efficiency')
    expect(trimEfficiency(0.4, 1.1), 'mistrimmed yards lose efficiency').toBeLessThan(0.9)
    expect(
      trimEfficiency(degToRad(-70), degToRad(70)),
      'yards left fully aback have almost no drive coefficient',
    ).toBeLessThan(0.1)
  })

  test('each rig keeps its own no-go, peak and run polar', () => {
    const presets = ['sloop', 'brigantine', 'galleon']
    const noGoValues = [38, 50, 58]
    const peakAwaValues = [110, 125, 135]
    const peakDriveValues = [1.12, 1.2, 1.28]
    const runFactorValues = [0.85, 0.72, 0.62]
    for (let i = 0; i < presets.length; i++) {
      const noGo = noGoValues[i] ?? 0
      const peakAwa = peakAwaValues[i] ?? 0
      const peakDrive = peakDriveValues[i] ?? 0
      const runFactor = runFactorValues[i] ?? 0
      const name = presets[i]
      expect(
        polarDrive(noGo - 1, noGo, peakAwa, peakDrive, runFactor) <= 0,
        `${name} stays in irons just inside its no-go angle`,
      ).toBe(true)
      expect(
        polarDrive(noGo + 5, noGo, peakAwa, peakDrive, runFactor) > 0,
        `${name} draws once clear of its no-go angle`,
      ).toBe(true)
      near(
        polarDrive(peakAwa, noGo, peakAwa, peakDrive, runFactor),
        peakDrive,
        0.000001,
        `${name} peaks at its own best point of sail`,
      )
      expect(
        polarDrive(peakAwa, noGo, peakAwa, peakDrive, runFactor) >
          polarDrive(peakAwa - 20, noGo, peakAwa, peakDrive, runFactor),
        `${name} drives hardest at its peak angle`,
      ).toBe(true)
      expect(
        polarDrive(peakAwa, noGo, peakAwa, peakDrive, runFactor) >
          polarDrive(180, noGo, peakAwa, peakDrive, runFactor),
        `${name} loses drive on a dead run`,
      ).toBe(true)
    }
  })

  test('point of sail follows hoist, trim and the anchor latch', () => {
    const spec = createScenarioSpec('open-sea')
    const sim = newSim(spec)
    const input = new HelmInput()
    const hull = new HullState()
    hull.pos = cloneVec3(spec.spawnPos)
    hull.quat = { x: 0, y: 0, z: 0, w: 1 }
    const dt = DT

    input.setValues(0, 0, -1, 0, true, false)
    sim.computeStep(hull, input, dt)
    const tel = sim.telemetry
    expect(tel.pointOfSail, 'a furled ship reports FURLED').toBe('FURLED')

    input.setValues(0, 1, 1, 0, true, false)
    sim.computeStep(hull, input, dt)
    expect(tel.pointOfSail, 'the open-sea trade wind is a beam reach').toBe('BEAM')

    input.setValues(0, 0, -1, 0, true, true)
    sim.computeStep(hull, input, dt)
    expect(tel.anchorDown, 'the anchor input latches anchorDown').toBe(true)
    expect(tel.pointOfSail, 'an anchored ship reports ANCHOR').toBe('ANCHOR')

    const ironsSpec = createScenarioSpec('open-sea')
    ironsSpec.windToDeg = 180
    const ironsSim = newSim(ironsSpec)
    const ironsInput = new HelmInput()
    ironsInput.setValues(0, 0, 1, 0, true, false)
    ironsSim.computeStep(hull, ironsInput, dt)
    expect(ironsSim.telemetry.pointOfSail, 'sailing dead into the wind reports IRONS').toBe('IRONS')
    expect(
      ironsSim.telemetry.apparentWindRelDeg,
      'dead upwind apparent angle sits at zero',
    ).toBeGreaterThan(-1)
  })

  test('auto-trim out-sails manual yards left square', () => {
    const spec = createScenarioSpec('open-sea')
    const autoSim = newSim(spec)
    const manualSim = newSim(spec)
    const hull = new HullState()
    hull.pos = cloneVec3(spec.spawnPos)
    hull.quat = { x: 0, y: 0, z: 0, w: 1 }
    const autoInput = new HelmInput()
    autoInput.setValues(0, 0, 1, 0, true, false)
    const manualInput = new HelmInput()
    manualInput.setValues(0, 0, 1, 0, false, false)
    for (let i = 0; i < 120; i++) {
      autoSim.computeStep(hull, autoInput, DT)
      manualSim.computeStep(hull, manualInput, DT)
    }
    const autoTel = autoSim.telemetry
    const manualTel = manualSim.telemetry
    expect(autoTel.autoTrim, 'auto-trim stays enabled').toBe(true)
    expect(manualTel.autoTrim, 'manual trim disables auto-trim').toBe(false)
    near(manualTel.yardAngleRad, 0, 0.000001, 'manual trim holds the yards square')
    expect(
      autoTel.sailEfficiency,
      'auto-trim out-sails untrimmed yards on a beam reach',
    ).toBeGreaterThan(manualTel.sailEfficiency + 0.2)
  })

  test('weather helm mirrors exactly across the two tacks with zero explicit torque', () => {
    const shipConfig = config()
    const input = new HelmInput()
    const dt = DT

    const portSpec = createScenarioSpec('open-sea')
    portSpec.windToDeg = 90
    const portHull = new HullState()
    portHull.pos = cloneVec3(portSpec.spawnPos)
    // Godot's Vector3.BACK is +Z: a -0.3 rad roll about the forward axis.
    portHull.quat = quatFromAxisAngle(vec3(0, 0, 1), -0.3)
    expect(
      heelRad(basisFromQuat(portHull.quat)),
      'a port tack heels the mast to starboard',
    ).toBeGreaterThan(0)
    const portOut = new StepOutput()
    const portTel = new Telemetry()
    portTel.sailHoist = 1
    applySails(portHull, shipConfig, input, portSpec, 0, dt, portOut, portTel)
    const portYaw = netYaw(portOut)
    near(portOut.torqueImpulse.y, 0, 0.0000001, 'weather helm is no longer an explicit torque')
    expect(portYaw, 'weather helm on a port tack yaws the bow to port (+Y)').toBeGreaterThan(0)

    const stbdSpec = createScenarioSpec('open-sea')
    stbdSpec.windToDeg = 270
    const stbdHull = new HullState()
    stbdHull.pos = cloneVec3(stbdSpec.spawnPos)
    stbdHull.quat = quatFromAxisAngle(vec3(0, 0, 1), 0.3)
    expect(
      heelRad(basisFromQuat(stbdHull.quat)),
      'a starboard tack heels the mast to port',
    ).toBeLessThan(0)
    const stbdOut = new StepOutput()
    const stbdTel = new Telemetry()
    stbdTel.sailHoist = 1
    applySails(stbdHull, shipConfig, input, stbdSpec, 0, dt, stbdOut, stbdTel)
    const stbdYaw = netYaw(stbdOut)
    expect(stbdYaw, 'weather helm on a starboard tack yaws the bow to starboard (-Y)').toBeLessThan(
      0,
    )
    expect(
      Math.abs(stbdYaw + portYaw),
      'weather helm mirrors exactly across the two tacks',
    ).toBeLessThan(0.001)
  })

  test('backed sails brake, heave to and never over-accelerate astern', () => {
    const runTel = new Telemetry()
    runTel.sailHoist = 1
    const runOut = new StepOutput()
    const runForward = applyBackedTrial(3, runTel, runOut)
    expect(runTel.sailBacked, 'braced aback with an astern command reports sailBacked').toBe(true)
    const first = runOut.pointImpulses[0]
    if (!first) throw new Error('missing ship impulse')
    expect(
      first.x * runForward.x + first.y * runForward.y + first.z * runForward.z,
      'a backed sail making way ahead brakes instead of driving',
    ).toBeLessThan(0)
    expect(runTel.pointOfSail, 'a backed sail still moving fast reports BACKED').toBe('BACKED')
    expect(runTel.reefStage, 'a fully hoisted backed sail stays at FULL reef stage').toBe('FULL')

    const hoveTel = new Telemetry()
    hoveTel.sailHoist = 1
    const hoveOut = new StepOutput()
    applyBackedTrial(0.5, hoveTel, hoveOut)
    expect(hoveTel.sailBacked, 'braced aback at low speed still reports sailBacked').toBe(true)
    expect(hoveTel.pointOfSail, 'a nearly stopped backed ship reports HOVE TO').toBe('HOVE TO')

    const asternTel = new Telemetry()
    asternTel.sailHoist = 1
    const asternOut = new StepOutput()
    const asternForward = applyBackedTrial(-0.5, asternTel, asternOut)
    const asternFirst = asternOut.pointImpulses[0]
    if (!asternFirst) throw new Error('missing astern impulse')
    expect(
      asternFirst.x * asternForward.x +
        asternFirst.y * asternForward.y +
        asternFirst.z * asternForward.z,
      'a backed sail cannot accelerate a ship already running astern without limit',
    ).toBeGreaterThanOrEqual(0)

    const trimSpec = createScenarioSpec('open-sea')
    const trimHull = new HullState()
    trimHull.pos = cloneVec3(trimSpec.spawnPos)
    trimHull.quat = { x: 0, y: 0, z: 0, w: 1 }
    const trimInput = new HelmInput()
    trimInput.setValues(0, 0, 1, 0, true, false)
    const trimTel = new Telemetry()
    trimTel.sailHoist = 1
    const trimOut = new StepOutput()
    applySails(trimHull, config(), trimInput, trimSpec, 0, DT, trimOut, trimTel)
    expect(trimTel.sailBacked, 'normal auto-trimmed canvas is not backed').toBe(false)
  })

  test('the galleon dead run is blanketed far below its broad reach', () => {
    const peak = polarDrive(135, 58, 135, 1.28, 0.62)
    const deadRun = polarDrive(180, 58, 135, 1.28, 0.62)
    near(peak, 1.28, 0.000001, 'the galleon peaks on its broad reach')
    near(deadRun, 1.28 * 0.62, 0.000001, 'galleon mast blanketing cuts a dead run to 62%')
    expect(deadRun < peak * 0.9, 'a galleon dead run is well slower than its broad reach').toBe(
      true,
    )
    expect(
      polarDrive(180, 38) > deadRun,
      'the sloop loses far less drive on a dead run than the galleon',
    ).toBe(true)
  })

  test('hoist maps onto the four reef stages', () => {
    const shipConfig = config()
    const spec = createScenarioSpec('open-sea')
    const hull = new HullState()
    hull.pos = cloneVec3(spec.spawnPos)
    hull.quat = { x: 0, y: 0, z: 0, w: 1 }
    const hoists = [0, 0.3, 0.65, 1]
    const stages = ['FURLED', 'REEFED', 'FIGHTING', 'FULL']
    const input = new HelmInput()
    for (const [i, hoist] of hoists.entries()) {
      const stage = stages[i]
      if (stage === undefined) throw new Error(`missing reef stage ${i}`)
      const tel = new Telemetry()
      const out = new StepOutput()
      input.setValues(0, 0, hoist, 0, true, false)
      applySails(hull, shipConfig, input, spec, 0, DT, out, tel)
      expect(
        tel.reefStage,
        `hoist ${hoist} reports reef stage ${stage} (got ${tel.reefStage})`,
      ).toBe(stage)
    }
  })
})

function applyBackedTrial(
  vFwd: number,
  tel: Telemetry,
  out: StepOutput,
): { x: number; y: number; z: number } {
  const shipConfig = config()
  const spec = createScenarioSpec('open-sea')
  spec.windToDeg = 90
  const hull = new HullState()
  hull.pos = cloneVec3(spec.spawnPos)
  hull.quat = { x: 0, y: 0, z: 0, w: 1 }
  hull.vel = vec3(0, 0, -vFwd)
  const forward = vec3(0, 0, -1)
  const input = new HelmInput()
  input.setValues(0, 0, 1, 0, true, false)
  applySails(hull, shipConfig, input, spec, 0, DT, out, tel)
  tel.yardAngleRad = -tel.optimalYardAngleRad
  input.setValues(0, 0, 1, 0, true, false, true)
  out.reset()
  applySails(hull, shipConfig, input, spec, 0, DT, out, tel)
  return forward
}
