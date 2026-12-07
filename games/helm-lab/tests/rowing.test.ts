import { describe, expect, test } from 'bun:test'
import { HelmSim } from '../src/sim/helm-sim.ts'
import { lengthVec3, vec3 } from '../src/sim/math.ts'
import { applyRowing, HEADWIND_SAIL_PENALTY, WINDED_STEADY_REGEN_SCALE } from '../src/sim/rowing.ts'
import { applySails } from '../src/sim/sails.ts'
import { createScenarioSpec } from '../src/sim/scenarios.ts'
import {
  applyConfigDict,
  createShipConfig,
  HelmInput,
  HullState,
  type ShipConfig,
  StepOutput,
  Telemetry,
} from '../src/sim/types.ts'

/**
 * Port of `games/helm-lab/tests/pure/test_rowing.gd`: idle fast path, STEADY cruise
 * sustainability, blade-speed slip taper, HARD stamina drain, WINDED hysteresis, rest regen
 * bonuses, anchor/back gating, hoisted-sail luff drag, airborne oars, tide-relative slip,
 * sternway clamping, symmetric low-stamina recovery, oar pivot and stroke cadence.
 */

const DT = 1 / 60

function near(actual: number, expected: number, eps: number, label: string): void {
  expect(
    Math.abs(actual - expected),
    `${label} (got ${actual} expected ${expected})`,
  ).toBeLessThanOrEqual(eps)
}

function sloop(): ShipConfig {
  const cfg = createShipConfig()
  applyConfigDict(cfg, { preset: 'sloop' })
  return cfg
}

function freshTelemetry(): Telemetry {
  const tel = new Telemetry()
  tel.submergedFraction = 1
  tel.sailHoist = 0
  tel.apparentWindRelDeg = 0
  return tel
}

describe('helm-lab rowing', () => {
  test('the rested idle crew takes the zero-cost fast path', () => {
    const cfg = sloop()
    const hull = new HullState()
    const input = new HelmInput()
    const tel = freshTelemetry()
    const out = new StepOutput()
    applyRowing(hull, cfg, input, vec3(), DT, out, tel)
    near(lengthVec3(out.centralImpulse), 0, 0.000001, 'idle rowing emits zero central impulse')
    near(lengthVec3(out.torqueImpulse), 0, 0.000001, 'idle rowing emits zero yaw torque')
    near(tel.rowStamina, 1, 0.000001, 'idle crew stays at full stamina')
    expect(tel.rowEffort === 0 && !tel.rowWinded, 'idle effort stays 0 and rested').toBe(true)
  })

  test('STEADY cruise drives forward, drains nothing, and tapers at blade speed', () => {
    const cfg = sloop()
    const hull = new HullState()
    const input = new HelmInput()
    input.setValues(0, 0, -1, 0, true, false, false, 1)
    const tel = freshTelemetry()
    const out = new StepOutput()
    for (let i = 0; i < 60; i++) {
      out.reset()
      applyRowing(hull, cfg, input, vec3(), DT, out, tel)
    }
    expect(tel.rowEffort, 'STEADY rowing stays active').toBe(1)
    near(tel.rowStamina, 1, 0.000001, 'STEADY cruise drains zero stamina while fresh')
    expect(out.centralImpulse.z, 'STEADY rowing drives forward (-Z) from rest').toBeLessThan(-20)

    hull.vel = vec3(0, 0, -cfg.row_speed_ms * cfg.travel_speed_scale * 1.1)
    out.reset()
    applyRowing(hull, cfg, input, vec3(), DT, out, tel)
    near(
      lengthVec3(out.centralImpulse),
      0,
      0.000001,
      'oars add zero thrust once hull speed exceeds blade sweep speed',
    )
  })

  test('HARD sprint drains stamina to WINDED and demotes to blown STEADY', () => {
    const cfg = sloop()
    const hull = new HullState()
    const input = new HelmInput()
    input.setValues(0, 0, -1, 0, true, false, false, 2)
    const tel = freshTelemetry()
    const out = new StepOutput()

    applyRowing(hull, cfg, input, vec3(), DT, out, tel)
    const hardForce = lengthVec3(tel.rowForceWorld)
    expect(tel.rowEffort, 'HARD input engages effort 2 while rested').toBe(2)
    near(
      tel.rowStamina,
      1 - cfg.row_stamina_drain * DT,
      0.0001,
      'HARD drains stamina by row_stamina_drain * dt',
    )

    for (let i = 0; i < 420; i++) {
      out.reset()
      applyRowing(hull, cfg, input, vec3(), DT, out, tel)
      if (tel.rowWinded) break
    }
    expect(tel.rowWinded, 'hitting 0 stamina enters WINDED').toBe(true)
    expect(tel.rowEffort, 'WINDED demotes HARD pull to blown-crew STEADY').toBe(1)
    out.reset()
    applyRowing(hull, cfg, input, vec3(), DT, out, tel)
    const windedForce = lengthVec3(tel.rowForceWorld)
    expect(
      windedForce < hardForce * 0.45,
      `blown-crew STEADY delivers reduced thrust (${windedForce.toFixed(0)} vs ${hardForce.toFixed(0)} N)`,
    ).toBe(true)

    input.setValues(0, 0, -1, 0, true, false, false, 0)
    for (let i = 0; i < 180; i++) {
      out.reset()
      applyRowing(hull, cfg, input, vec3(), DT, out, tel)
    }
    expect(
      tel.rowStamina < 0.25 && tel.rowWinded,
      `WINDED stays latched below 25% (${tel.rowStamina.toFixed(3)})`,
    ).toBe(true)
    for (let i = 0; i < 180; i++) {
      out.reset()
      applyRowing(hull, cfg, input, vec3(), DT, out, tel)
    }
    expect(
      tel.rowStamina >= 0.25 && !tel.rowWinded,
      `WINDED clears once stamina reaches 25% (${tel.rowStamina.toFixed(3)})`,
    ).toBe(true)
  })

  test('rest regen grants 1.25x only when anchored or cleanly sailing', () => {
    const cfg = sloop()
    const hull = new HullState()
    const input = new HelmInput()
    const out = new StepOutput()

    const telBase = freshTelemetry()
    telBase.rowStamina = 0.2
    const telAnchor = freshTelemetry()
    telAnchor.rowStamina = 0.2
    telAnchor.anchorDown = true
    const telSail = freshTelemetry()
    telSail.rowStamina = 0.2
    telSail.sailHoist = 0.8
    telSail.sailEfficiency = 0.9
    telSail.sailLuff = 0
    const telIrons = freshTelemetry()
    telIrons.rowStamina = 0.2
    telIrons.sailHoist = 0.8
    telIrons.sailEfficiency = 0.9
    telIrons.sailLuff = 1

    for (let i = 0; i < 60; i++) {
      out.reset()
      applyRowing(hull, cfg, input, vec3(), DT, out, telBase)
      out.reset()
      applyRowing(hull, cfg, input, vec3(), DT, out, telAnchor)
      out.reset()
      applyRowing(hull, cfg, input, vec3(), DT, out, telSail)
      out.reset()
      applyRowing(hull, cfg, input, vec3(), DT, out, telIrons)
    }
    const baseGain = telBase.rowStamina - 0.2
    const anchorGain = telAnchor.rowStamina - 0.2
    const sailGain = telSail.rowStamina - 0.2
    const ironsGain = telIrons.rowStamina - 0.2
    near(baseGain, cfg.row_stamina_regen, 0.002, 'base regen matches row_stamina_regen')
    near(anchorGain, baseGain * 1.25, 0.002, 'anchored rest grants 1.25x stamina regen')
    near(sailGain, baseGain * 1.25, 0.002, 'clean sailing rest grants 1.25x stamina regen')
    near(
      ironsGain,
      baseGain,
      0.002,
      'luffing irons crew gets only base regen, never the sailing 1.25x bonus',
    )
  })

  test('backing canvas and the anchor latch ship the oars', () => {
    const cfg = sloop()
    const hull = new HullState()
    const out = new StepOutput()

    const telBack = freshTelemetry()
    const inBack = new HelmInput()
    inBack.setValues(0, 0, -1, 0, true, false, true, 2)
    applyRowing(hull, cfg, inBack, vec3(), DT, out, telBack)
    expect(telBack.rowEffort, 'holding BACK ships the oars (effort 0)').toBe(0)
    near(lengthVec3(out.centralImpulse), 0, 0.000001, 'BACK emits zero rowing impulse')
    near(telBack.rowStamina, 1, 0.000001, 'BACK does not drain rowing stamina')

    const telAnchor = freshTelemetry()
    telAnchor.anchorDown = true
    const inAnchor = new HelmInput()
    inAnchor.setValues(0, 0, -1, 0, true, true, false, 2)
    out.reset()
    applyRowing(hull, cfg, inAnchor, vec3(), DT, out, telAnchor)
    expect(telAnchor.rowEffort, 'anchorDown ships the oars (effort 0)').toBe(0)
    near(lengthVec3(out.centralImpulse), 0, 0.000001, 'anchorDown emits zero rowing impulse')
  })

  test('luffing canvas in a real headwind fights the oars', () => {
    const cfg = sloop()
    const hull = new HullState()
    const input = new HelmInput()
    input.setValues(0, 0, -1, 0, true, false, false, 1)

    const telFurled = freshTelemetry()
    telFurled.sailHoist = 0
    telFurled.sailLuff = 0
    telFurled.apparentWindSpeedKnots = 0
    const outFurled = new StepOutput()
    applyRowing(hull, cfg, input, vec3(), DT, outFurled, telFurled)

    const telHead = freshTelemetry()
    telHead.sailHoist = 1
    telHead.sailLuff = 1
    telHead.apparentWindSpeedKnots = 20
    telHead.apparentWindRelDeg = 0
    const outHead = new StepOutput()
    applyRowing(hull, cfg, input, vec3(), DT, outHead, telHead)

    const telRun = freshTelemetry()
    telRun.sailHoist = 1
    telRun.sailLuff = 0
    telRun.apparentWindSpeedKnots = 12
    telRun.apparentWindRelDeg = 160
    const outRun = new StepOutput()
    applyRowing(hull, cfg, input, vec3(), DT, outRun, telRun)

    const telCalm = freshTelemetry()
    telCalm.sailHoist = 1
    telCalm.sailLuff = 1
    telCalm.apparentWindSpeedKnots = 0
    telCalm.apparentWindRelDeg = 0
    const outCalm = new StepOutput()
    applyRowing(hull, cfg, input, vec3(), DT, outCalm, telCalm)

    const telClose = freshTelemetry()
    telClose.sailHoist = 1
    telClose.sailLuff = 0
    telClose.apparentWindSpeedKnots = 20
    telClose.apparentWindRelDeg = 40
    const outClose = new StepOutput()
    applyRowing(hull, cfg, input, vec3(), DT, outClose, telClose)

    const fFurled = lengthVec3(telFurled.rowForceWorld)
    const fHead = lengthVec3(telHead.rowForceWorld)
    near(
      fHead,
      fFurled * (1 - HEADWIND_SAIL_PENALTY),
      fFurled * 0.01,
      'luffing hoisted canvas dead upwind cuts sweep thrust by HEADWIND_SAIL_PENALTY',
    )
    near(lengthVec3(telRun.rowForceWorld), fFurled, fFurled * 0.01, 'following wind zero penalty')
    near(lengthVec3(telCalm.rowForceWorld), fFurled, fFurled * 0.01, 'dead calm zero penalty')
    near(
      lengthVec3(telClose.rowForceWorld),
      fFurled,
      fFurled * 0.01,
      'close-hauled drawing canvas zero penalty',
    )
    expect(
      telHead.rowSailDragPenalty,
      'headwind sail drag telemetry reports penalty',
    ).toBeGreaterThan(0.5)
    near(telCalm.rowSailDragPenalty, 0, 0.000001, 'dead calm reports zero sail drag penalty')
    near(
      telClose.rowSailDragPenalty,
      0,
      0.000001,
      'close-hauled drawing canvas reports zero sail drag penalty',
    )
  })

  test('the low-speed oar pivot yaws hard then fades with way on', () => {
    const cfg = sloop()
    const hull = new HullState()
    const input = new HelmInput()
    input.setValues(1, 0, -1, 0, true, false, false, 2)
    const tel = freshTelemetry()
    const out = new StepOutput()

    applyRowing(hull, cfg, input, vec3(), DT, out, tel)
    expect(
      out.torqueImpulse.y,
      `starboard helm while rowing produces NEGATIVE Y yaw (${out.torqueImpulse.y.toFixed(1)})`,
    ).toBeLessThan(-50)

    hull.vel = vec3(0, 0, -(cfg.row_pivot_speed_ms + 2) * cfg.travel_speed_scale)
    out.reset()
    applyRowing(hull, cfg, input, vec3(), DT, out, tel)
    near(
      out.torqueImpulse.y,
      0,
      0.0001,
      'low-speed oar pivot fades to zero once the ship has sailing way on',
    )
  })

  test('the stroke cadence fires exactly five pulses in 5.17 s', () => {
    const cfg = sloop()
    const hull = new HullState()
    const input = new HelmInput()
    input.setValues(0, 0, -1, 0, true, false, false, 1)
    const tel = freshTelemetry()
    const out = new StepOutput()
    let pulses = 0
    let entryPulse = false
    for (let i = 0; i < 310; i++) {
      out.reset()
      applyRowing(hull, cfg, input, vec3(), DT, out, tel)
      if (i === 0) entryPulse = tel.rowStrokePulse
      if (tel.rowStrokePulse) pulses += 1
    }
    expect(entryPulse, 'the first STEADY tick fires the OFF -> active catch pulse').toBe(true)
    expect(pulses, `STEADY cadence fires 5 stroke pulses over 5.17 s (got ${pulses})`).toBe(5)
  })

  test('airborne oars, following tide, sternway and symmetric STEADY recovery', () => {
    const cfg = sloop()
    const out = new StepOutput()
    const steadyInput = new HelmInput()
    steadyInput.setValues(0, 0, -1, 0, true, false, false, 1)

    const airHull = new HullState()
    const airInput = new HelmInput()
    airInput.setValues(1, 0, -1, 0, true, false, false, 2)
    const airTel = freshTelemetry()
    airTel.submergedFraction = 0
    applyRowing(airHull, cfg, airInput, vec3(), DT, out, airTel)
    near(lengthVec3(out.centralImpulse), 0, 0.000001, 'airborne oars emit zero central impulse')
    near(lengthVec3(out.torqueImpulse), 0, 0.000001, 'airborne oars emit zero yaw torque')

    const stillHull = new HullState()
    stillHull.vel = vec3(0, 0, -2.5)
    const stillTel = freshTelemetry()
    out.reset()
    applyRowing(stillHull, cfg, steadyInput, vec3(), DT, out, stillTel)
    const stillThrust = lengthVec3(stillTel.rowForceWorld)

    const tideHull = new HullState()
    tideHull.vel = vec3(0, 0, -2.5)
    const tideTel = freshTelemetry()
    out.reset()
    applyRowing(tideHull, cfg, steadyInput, vec3(0, 0, -1.5), DT, out, tideTel)
    const tideThrust = lengthVec3(tideTel.rowForceWorld)
    expect(
      tideThrust > stillThrust + 1,
      `a following current cuts blade slip and lifts thrust (${tideThrust.toFixed(0)} vs ${stillThrust.toFixed(0)} N)`,
    ).toBe(true)

    const restHull = new HullState()
    const restTel = freshTelemetry()
    out.reset()
    applyRowing(restHull, cfg, steadyInput, vec3(), DT, out, restTel)
    const restThrust = lengthVec3(restTel.rowForceWorld)

    const asternHull = new HullState()
    asternHull.vel = vec3(0, 0, 2)
    const asternTel = freshTelemetry()
    out.reset()
    applyRowing(asternHull, cfg, steadyInput, vec3(), DT, out, asternTel)
    const asternThrust = lengthVec3(asternTel.rowForceWorld)
    expect(asternThrust, 'sweeps under sternway never pull the hull backwards').toBeGreaterThan(0)
    near(
      asternThrust,
      restThrust,
      0.001,
      'sternway clamps blade slip to 1.0 so sweeps bite at the rest thrust',
    )

    const lowTel = freshTelemetry()
    lowTel.rowStamina = 0.05
    for (let i = 0; i < 60; i++) {
      out.reset()
      applyRowing(restHull, cfg, steadyInput, vec3(), DT, out, lowTel)
    }
    near(
      lowTel.rowStamina - 0.05,
      cfg.row_stamina_regen * WINDED_STEADY_REGEN_SCALE,
      0.002,
      'STEADY below 25% recovers at 0.60x regen even for a non-winded crew',
    )

    const cappedTel = freshTelemetry()
    cappedTel.rowStamina = 0.24
    for (let i = 0; i < 120; i++) {
      out.reset()
      applyRowing(restHull, cfg, steadyInput, vec3(), DT, out, cappedTel)
    }
    near(cappedTel.rowStamina, 0.25, 0.0001, 'STEADY recovery stops cleanly at 25% stamina')
    expect(cappedTel.rowWinded, 'non-winded STEADY recovery never latches WINDED').toBe(false)
  })

  test('the primed apparent wind matches the first sails tick', () => {
    const scenario = createScenarioSpec('upwind-tack')
    const cfg = sloop()
    const sim = new HelmSim(1, scenario, cfg)
    const primed = sim.telemetry
    const primedKn = primed.apparentWindSpeedKnots
    const primedRel = primed.apparentWindRelDeg

    const hull = sim.hull
    const simCfg = sim.config
    near(scenario.initialSpeedMs, 3.8, 0.0001, 'upwind-tack spawns with a rolling start')
    near(simCfg.travel_speed_scale, 1.8, 0.0001, 'the sloop travels at 1.8x speed scale')
    const input = new HelmInput()
    const out = new StepOutput()
    const firstTel = new Telemetry()
    applySails(hull, simCfg, input, scenario, 0, DT, out, firstTel)
    near(
      primedKn,
      firstTel.apparentWindSpeedKnots,
      0.02,
      'primed apparent wind speed matches tick-1 applySails',
    )
    near(
      primedRel,
      firstTel.apparentWindRelDeg,
      0.02,
      'primed apparent wind angle matches tick-1 applySails',
    )
    expect(
      Math.abs(primedRel) > 1,
      `the rolling upwind-tack spawn carries a real apparent wind angle (${primedRel.toFixed(2)} deg)`,
    ).toBe(true)
  })
})
