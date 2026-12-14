import { describe, expect, test } from 'bun:test'
import { hashState } from '@lab/core'
import { HelmSim, SCENARIO_IDS as SIM_SCENARIO_IDS } from '../src/sim/helm-sim.ts'
import { copyVec3, quatFromAxisAngle, rotateVec3ByQuat, scaleVec3, vec3 } from '../src/sim/math.ts'
import { createScenarioSpec, SCENARIO_IDS } from '../src/sim/scenarios.ts'
import {
  applyConfigDict,
  createShipConfig,
  HelmInput,
  HullState,
  type ScenarioSpec,
  SHIP_CONFIG_KEYS,
  type ShipConfig,
  shipConfigToDict,
  Telemetry,
} from '../src/sim/types.ts'
import { getPresetConfig, PRESET_IDS } from '../src/sim.ts'
import tuning from '../src/tuning.json'

/**
 * Port of `games/helm-lab/tests/pure/test_presets_scenarios.gd`: all five proving-ground
 * scenarios, shared landmarks, the ship-config and telemetry field contracts, preset/tuning
 * parity, the serialize key set, HelmInput control aliases, live config rebuild and bit-identical
 * replay of the whole pure simulation.
 */

const DT = 1 / 60
const CONFIG_FIELD_COUNT = 51
const REMOVED_CONFIG_FIELDS = [
  'keel_drag_lat',
  'keel_lift_coeff',
  'rudder_authority',
  'weather_helm',
]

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

function expectDict(
  actual: Record<string, unknown>,
  expected: Record<string, number | string>,
  label: string,
): void {
  expect(
    Object.keys(expected).length,
    `${label} expectation covers all ${CONFIG_FIELD_COUNT}`,
  ).toBe(CONFIG_FIELD_COUNT)
  expect(Object.keys(actual).length, `${label} has all ${CONFIG_FIELD_COUNT} fields`).toBe(
    CONFIG_FIELD_COUNT,
  )
  expect(Object.keys(actual), `${label} declares the fields in contract order`).toEqual(
    Object.keys(expected),
  )
  for (const [key, want] of Object.entries(expected)) {
    const got = actual[key]
    if (got === undefined) {
      expect(false, `${label} is missing ${key}`).toBe(true)
      continue
    }
    if (typeof want === 'number') {
      expect(typeof got === 'number', `${label} ${key} is numeric`).toBe(true)
      near(got as number, want, 0.000001, `${label} ${key}`)
    } else {
      expect(got === want, `${label} ${key} = ${String(got)} (expected ${String(want)})`).toBe(true)
    }
  }
}

const SLOOP: Record<string, number | string> = {
  preset: 'sloop',
  mass: 4200,
  hull_length: 11,
  hull_beam: 3.6,
  hull_draft: 1.15,
  rest_depth: 0.58,
  mast_count: 1,
  inertia_x: 84000,
  inertia_y: 104000,
  inertia_z: 17500,
  buoyancy_damping: 3200,
  righting_stiffness: 14000,
  gm_roll: 1,
  pitch_damping: 12500,
  roll_damping: 16000,
  yaw_damping: 24000,
  surge_drag_lin: 65,
  surge_drag_quad: 22,
  wave_drag_coeff: 0.18,
  keel_lat_area: 4,
  keel_cl_slope: 0.25,
  keel_ar_eff: 0.5,
  clr_forward_frac: 0.06,
  rudder_max_deg: 32,
  rudder_rate_deg: 85,
  rudder_area: 0.28,
  min_steer_flow: 2.5,
  sail_area: 64,
  sail_ce_height: 3.8,
  sail_ce_z: 0.55,
  sail_trim_max_deg: 80,
  polar_peak_awa_deg: 110,
  polar_peak_drive: 1.65,
  polar_run_factor: 0.92,
  no_go_deg: 38,
  hoist_rate: 1.1,
  trim_rate_deg: 65,
  anchor_stiffness: 2400,
  anchor_damping: 1200,
  anchor_drag: 1800,
  anchor_hold_factor: 0.45,
  wind_speed_override: -1,
  sea_state_override: -1,
  travel_speed_scale: 1.8,
  row_thrust: 2400,
  row_speed_ms: 2.25,
  row_sprint_mult: 1.8,
  row_stamina_drain: 0.16,
  row_stamina_regen: 0.06,
  row_pivot_torque: 6000,
  row_pivot_speed_ms: 2.5,
}

const BRIGANTINE: Record<string, number | string> = {
  preset: 'brigantine',
  mass: 9500,
  hull_length: 16,
  hull_beam: 4.8,
  hull_draft: 1.45,
  rest_depth: 0.72,
  mast_count: 2,
  inertia_x: 324000,
  inertia_y: 410000,
  inertia_z: 65000,
  buoyancy_damping: 6800,
  righting_stiffness: 34000,
  gm_roll: 0.9,
  pitch_damping: 32000,
  roll_damping: 44000,
  yaw_damping: 145000,
  surge_drag_lin: 125,
  surge_drag_quad: 36,
  wave_drag_coeff: 0.22,
  keel_lat_area: 7.5,
  keel_cl_slope: 0.25,
  keel_ar_eff: 0.55,
  clr_forward_frac: 0.06,
  rudder_max_deg: 30,
  rudder_rate_deg: 70,
  rudder_area: 0.52,
  min_steer_flow: 2.8,
  sail_area: 124,
  sail_ce_height: 4.5,
  sail_ce_z: 0.5,
  sail_trim_max_deg: 68,
  polar_peak_awa_deg: 125,
  polar_peak_drive: 1.8,
  polar_run_factor: 0.84,
  no_go_deg: 50,
  hoist_rate: 0.95,
  trim_rate_deg: 58,
  anchor_stiffness: 5200,
  anchor_damping: 2600,
  anchor_drag: 3800,
  anchor_hold_factor: 0.45,
  wind_speed_override: -1,
  sea_state_override: -1,
  travel_speed_scale: 1.8,
  row_thrust: 4400,
  row_speed_ms: 1.75,
  row_sprint_mult: 1.7,
  row_stamina_drain: 0.12,
  row_stamina_regen: 0.045,
  row_pivot_torque: 14000,
  row_pivot_speed_ms: 2.5,
}

const GALLEON: Record<string, number | string> = {
  preset: 'galleon',
  mass: 21000,
  hull_length: 22,
  hull_beam: 6.4,
  hull_draft: 1.85,
  rest_depth: 0.92,
  mast_count: 3,
  inertia_x: 1207500,
  inertia_y: 1520000,
  inertia_z: 273000,
  buoyancy_damping: 14500,
  righting_stiffness: 92000,
  gm_roll: 0.8,
  pitch_damping: 90000,
  roll_damping: 127000,
  yaw_damping: 280000,
  surge_drag_lin: 260,
  surge_drag_quad: 82,
  wave_drag_coeff: 1.15,
  keel_lat_area: 16,
  keel_cl_slope: 0.25,
  keel_ar_eff: 0.7,
  clr_forward_frac: 0.06,
  rudder_max_deg: 28,
  rudder_rate_deg: 55,
  rudder_area: 0.65,
  min_steer_flow: 3,
  sail_area: 190,
  sail_ce_height: 5,
  sail_ce_z: 0.8,
  sail_trim_max_deg: 32,
  polar_peak_awa_deg: 135,
  polar_peak_drive: 1.95,
  polar_run_factor: 0.78,
  no_go_deg: 58,
  hoist_rate: 0.8,
  trim_rate_deg: 48,
  anchor_stiffness: 11000,
  anchor_damping: 5400,
  anchor_drag: 8200,
  anchor_hold_factor: 0.45,
  wind_speed_override: -1,
  sea_state_override: -1,
  travel_speed_scale: 1.8,
  row_thrust: 7200,
  row_speed_ms: 1.25,
  row_sprint_mult: 1.6,
  row_stamina_drain: 0.08,
  row_stamina_regen: 0.03,
  row_pivot_torque: 30000,
  row_pivot_speed_ms: 2.0,
}

function spawnHull(spec: ScenarioSpec): HullState {
  const hull = new HullState()
  const quat = quatFromAxisAngle(vec3(0, 1, 0), spec.spawnYaw)
  hull.pos = copyVec3(vec3(), spec.spawnPos)
  hull.quat = quat
  hull.vel = scaleVec3(rotateVec3ByQuat(vec3(0, 0, -1), quat), spec.initialSpeedMs)
  return hull
}

function advance(sim: HelmSim, hull: HullState, input: HelmInput, shipConfig: ShipConfig): void {
  const out = sim.computeStep(hull, input, DT)
  hull.vel.x += out.centralImpulse.x / shipConfig.mass
  hull.vel.y += out.centralImpulse.y / shipConfig.mass
  hull.vel.z += out.centralImpulse.z / shipConfig.mass
  hull.pos.x += hull.vel.x * DT
  hull.pos.y += hull.vel.y * DT
  hull.pos.z += hull.vel.z * DT
  sim.updatePostSolverTelemetry(hull, DT)
}

describe('helm-lab presets and scenarios', () => {
  test('the five scenarios and three presets are declared in contract order', () => {
    expect(SIM_SCENARIO_IDS.length, 'there are five QA scenarios').toBe(5)
    expect(SCENARIO_IDS, 'sim and scenarios agree on the scenario list').toEqual([
      ...SIM_SCENARIO_IDS,
    ])
    expect(at(SIM_SCENARIO_IDS, 4, 'scenarios'), 'scenario 4 is the sandbar run').toBe('sandbar')
    expect(PRESET_IDS.length, 'there are three ship presets').toBe(3)
    expect(at(PRESET_IDS, 0, 'presets'), 'preset 0 is the Corsair Sloop').toBe('sloop')
    expect(at(PRESET_IDS, 1, 'presets'), 'preset 1 is the Raider Brigantine').toBe('brigantine')
    expect(at(PRESET_IDS, 2, 'presets'), 'preset 2 is the Dread Galleon').toBe('galleon')
    const fallback = createScenarioSpec('nonsense')
    expect(fallback.id, 'an unknown scenario falls back to open-sea').toBe('open-sea')
  })

  test('every scenario shares the same twelve islands, landmarks and buoys', () => {
    const spec = createScenarioSpec('open-sea')
    expect(spec.islands.length, 'the archipelago has twelve islands').toBe(12)
    const first = at(spec.islands, 0, 'islands')
    expect(first.id, 'island 0 is the Twin Stack').toBe('twin-stack')
    expect(
      first.pos.x === 175 && first.pos.y === 0 && first.pos.z === -80,
      'Twin Stack position',
    ).toBe(true)
    expect(first.kind, 'Twin Stack is a sea stack').toBe('stack')
    near(first.radius, 14, 0, 'Twin Stack radius')
    near(first.height, 30, 0, 'Twin Stack height')
    const second = at(spec.islands, 1, 'islands')
    expect(
      second.pos.x === -150 && second.pos.y === 0 && second.pos.z === -140,
      'Reef Pillar position',
    ).toBe(true)
    near(second.radius, 11, 0, 'Reef Pillar radius')
    const third = at(spec.islands, 2, 'islands')
    expect(
      third.pos.x === 120 && third.pos.y === 0 && third.pos.z === -330,
      'Outer Crag position',
    ).toBe(true)
    near(third.radius, 24, 0, 'Outer Crag radius')
    expect(spec.landmarks.length, 'lighthouse, fort, two jetties and beached wreck').toBe(5)
    expect(
      spec.hulk.pos.x === 52 && spec.hulk.pos.y === 0 && spec.hulk.pos.z === -82,
      'the target hulk drifts at its mark',
    ).toBe(true)
    near(spec.hulk.yaw, 0.45, 0, 'the target hulk sits at 0.45 rad')
    expect(spec.buoys.length, 'gates, slalom and harbour markers float').toBe(12)
    const b0 = at(spec.buoys, 0, 'buoys')
    expect(b0.kind, 'the first pair marks a speed gate').toBe('gate')
    expect(b0.pos.x === -12 && b0.pos.z === -35, 'near gate west buoy').toBe(true)
    const b1 = at(spec.buoys, 1, 'buoys')
    expect(b1.pos.x === 12 && b1.pos.z === -35, 'near gate east buoy').toBe(true)
    const b2 = at(spec.buoys, 2, 'buoys')
    expect(b2.pos.x === -12 && b2.pos.z === -75, 'far gate west buoy').toBe(true)
    const b3 = at(spec.buoys, 3, 'buoys')
    expect(b3.pos.x === 12 && b3.pos.z === -75, 'far gate east buoy').toBe(true)
    expect(at(spec.buoys, 4, 'buoys').kind, 'the slalom channel follows the gates').toBe('slalom')
    expect(at(spec.buoys, 9, 'buoys').pos.z, 'the slalom ends at z = -185').toBe(-185)
  })

  test('scenario spawn, wind and sea values are pinned', () => {
    const openSea = createScenarioSpec('open-sea')
    expect(
      openSea.spawnPos.x === 0 && openSea.spawnPos.y === 0 && openSea.spawnPos.z === 40,
      'open-sea spawn',
    ).toBe(true)
    near(openSea.spawnYaw, 0, 0, 'open-sea faces north')
    near(openSea.initialSpeedMs, 0, 0, 'open-sea starts at rest')
    near(openSea.initialHoist, 0, 0, 'open-sea starts furled')
    near(openSea.windToDeg, 105, 0, 'open-sea trade wind bearing')
    near(openSea.windSpeedMs, 7.8, 0, 'open-sea wind speed')
    near(openSea.seaState, 1, 0, 'open-sea sea state')
    near(openSea.arenaRadius, 800, 0, 'the arena is an 800 m radius')

    const upwind = createScenarioSpec('upwind-tack')
    expect(upwind.id, 'upwind-tack id').toBe('upwind-tack')
    expect(
      upwind.spawnPos.x === 0 && upwind.spawnPos.y === 0 && upwind.spawnPos.z === 20,
      'upwind-tack spawn',
    ).toBe(true)
    near(upwind.spawnYaw, -0.785, 0, 'upwind-tack starts 45 degrees off the wind')
    near(upwind.initialSpeedMs, 3.8, 0, 'upwind-tack rolling start')
    near(upwind.initialHoist, 0.85, 0, 'upwind-tack starts nearly full canvas')
    near(upwind.windToDeg, 180, 0, 'upwind-tack wind blows toward South')
    near(upwind.windSpeedMs, 11, 0, 'upwind-tack wind speed')
    near(upwind.seaState, 1, 0, 'upwind-tack sea state')

    const squall = createScenarioSpec('squall-waves')
    expect(squall.id, 'squall-waves id').toBe('squall-waves')
    expect(
      squall.spawnPos.x === 0 && squall.spawnPos.y === 0 && squall.spawnPos.z === 10,
      'squall-waves spawn',
    ).toBe(true)
    near(squall.initialSpeedMs, 4.5, 0, 'squall-waves rolling start')
    near(squall.initialHoist, 0.8, 0, 'squall-waves canvas')
    near(squall.windToDeg, 115, 0, 'squall-waves wind bearing')
    near(squall.windSpeedMs, 14.5, 0, 'squall-waves wind speed')
    near(squall.seaState, 2, 0, 'squall-waves heavy sea state')

    const cove = createScenarioSpec('cove-lee')
    expect(cove.id, 'cove-lee id').toBe('cove-lee')
    expect(
      cove.spawnPos.x === 212 && cove.spawnPos.y === 0 && cove.spawnPos.z === 60,
      'cove-lee spawn',
    ).toBe(true)
    near(cove.initialSpeedMs, 4, 0, 'cove-lee rolling start')
    near(cove.initialHoist, 0.8, 0, 'cove-lee canvas')
    near(cove.windToDeg, 90, 0, 'cove-lee wind blows East')
    near(cove.windSpeedMs, 11, 0, 'cove-lee wind speed')
    near(cove.seaState, 0.85, 0, 'cove-lee sea state')
  })

  test('ShipConfig, tuning and all three presets share the 51-field contract order', () => {
    const defaults = shipConfigToDict(createShipConfig())
    expect(Object.keys(defaults).length, 'ShipConfig declares all 51 fields').toBe(
      CONFIG_FIELD_COUNT,
    )
    expect(Object.keys(defaults), 'ShipConfig declares the contract order').toEqual([
      ...SHIP_CONFIG_KEYS,
    ])
    for (const gone of REMOVED_CONFIG_FIELDS) {
      expect(Object.hasOwn(defaults, gone), `ShipConfig no longer exposes ${gone}`).toBe(false)
    }
    expectDict({ ...defaults }, SLOOP, 'ShipConfig defaults')

    const tuningDict = tuning as Record<string, number | string>
    expect(Object.keys(tuningDict), 'tuning.json exports match names and order').toEqual(
      Object.keys(defaults),
    )
    expect(Object.keys(tuningDict).length, 'tuning.json exports all 51 fields').toBe(
      CONFIG_FIELD_COUNT,
    )
    expectDict({ ...tuningDict }, SLOOP, 'tuning.json')

    expectDict({ ...shipConfigToDict(getPresetConfig('sloop')) }, SLOOP, 'preset sloop')
    expectDict(
      { ...shipConfigToDict(getPresetConfig('brigantine')) },
      BRIGANTINE,
      'preset brigantine',
    )
    expectDict({ ...shipConfigToDict(getPresetConfig('galleon')) }, GALLEON, 'preset galleon')
  })

  test('serialize exposes exactly the 34-field telemetry contract', () => {
    const spec = createScenarioSpec('open-sea')
    const sim = new HelmSim(1, spec, config())
    const state = sim.serialize()
    const expectedKeys = [
      'tick',
      'elapsed',
      'scenario',
      'preset',
      'pos',
      'vel',
      'speedKn',
      'stwKn',
      'maxSpeedKn',
      'headingDeg',
      'heelDeg',
      'maxHeelDeg',
      'rollRateDegS',
      'pitchDeg',
      'leewayDeg',
      'sailHoist',
      'yardAngleDeg',
      'sailEfficiency',
      'sailLuff',
      'pointOfSail',
      'windShadow',
      'trueWindKn',
      'appWindKn',
      'anchorDown',
      'anchorDragging',
      'sailBacked',
      'gunportClearance',
      'bowSlamCount',
      'seaState',
      'ukc',
      'aground',
      'rowEffort',
      'rowStamina',
      'rowWinded',
    ]
    expect(Object.keys(state).length, 'serialize exposes exactly the contract keys').toBe(
      expectedKeys.length,
    )
    for (const key of expectedKeys) {
      expect(Object.hasOwn(state, key), `serialize contains ${key}`).toBe(true)
    }
    expect(state.scenario, 'serialize scenario id').toBe('open-sea')
    expect(state.preset, 'serialize preset id').toBe('sloop')
    const pos = state.pos as number[]
    const vel = state.vel as number[]
    expect(pos.length, 'serialize position is an [x, y, z] array').toBe(3)
    expect(vel.length, 'serialize velocity is an [x, y, z] array').toBe(3)
    near(at(pos, 0, 'pos'), 0, 0.001, 'fresh spawn x')
    near(at(pos, 2, 'pos'), 40, 0.001, 'fresh spawn z')
    near(state.seaState as number, 1, 0.001, 'fresh sea state reflects the scenario')
    expect(Boolean(state.anchorDown), 'the anchor starts raised').toBe(false)
    expect(state.bowSlamCount, 'no bow slams on a fresh sim').toBe(0)
  })

  test('HelmInput aliases steer/throttle/handbrake/hoist and defaults safely', () => {
    const input = new HelmInput()
    input.applyDict({ steer: 0.5, throttle: 0.75, handbrake: 1, hoist: 0.6 })
    near(input.helm, 0.5, 0.000001, 'steer aliases helm')
    near(input.hoistAxis, 0.75, 0.000001, 'throttle aliases hoistAxis')
    near(input.hoistTarget, 0.6, 0.000001, 'hoist is a direct target')
    expect(input.anchor, 'handbrake aliases the anchor latch').toBe(true)

    const empty = new HelmInput()
    empty.applyDict({})
    near(empty.helm, 0, 0, 'empty input leaves the helm centred')
    near(empty.hoistAxis, 0, 0, 'empty input leaves the hoist axis idle')
    near(empty.hoistTarget, -1, 0, 'no hoist target means axis control')
    expect(empty.anchor, 'empty input raises the anchor').toBe(false)
    expect(empty.back, 'empty input does not command astern').toBe(false)
    expect(empty.autoTrim, 'auto-trim defaults on').toBe(true)

    const backing = new HelmInput()
    backing.applyDict({ back: true, row_effort: 2 })
    expect(backing.back, 'the back flag reaches the input contract').toBe(true)
    expect(backing.rowEffort, 'row_effort reaches the input contract').toBe(2)
    backing.applyDict({ row: 1 })
    expect(backing.rowEffort, 'row aliases row_effort').toBe(1)
    backing.setValues(0, 0, -1, 0, true, false)
    expect(backing.back, 'setValues leaves the back flag false by default').toBe(false)
    expect(backing.rowEffort, 'setValues leaves rowEffort 0 by default').toBe(0)
    backing.setValues(0, 0, -1, 0, true, false, true, 2)
    expect(backing.back, 'setValues carries the trailing back flag').toBe(true)
    expect(backing.rowEffort, 'setValues carries the trailing rowEffort').toBe(2)

    const trimmed = new HelmInput()
    trimmed.applyDict({ trim_axis: 0.4, auto_trim: true, anchor: true })
    near(trimmed.trimAxis, 0.4, 0.000001, 'manual trim axis is held')
    expect(trimmed.autoTrim, 'an explicit auto_trim wins over the trim axis').toBe(true)
    expect(trimmed.anchor, 'an explicit anchor latch is honoured').toBe(true)

    const aliased = new HelmInput()
    aliased.applyDict({ helm: -0.4, steer: 0.9 })
    near(aliased.helm, -0.4, 0.000001, 'helm takes precedence over steer')
  })

  test('fresh telemetry starts at the documented neutral state', () => {
    const telemetry = new Telemetry()
    near(telemetry.gmEffective, 0, 0, 'gmEffective starts at zero')
    near(telemetry.gunportClearance, 0, 0, 'gunportClearance starts at zero')
    near(telemetry.stwKnots, 0, 0, 'speed through water starts at zero')
    near(telemetry.ukc, 20, 0, 'under-keel clearance starts deep at 20 m')
    expect(telemetry.aground, 'a fresh ship is not aground').toBe(false)
    expect(telemetry.sailBacked, 'sails start drawing forward, not backed').toBe(false)
    expect(telemetry.reefStage, 'a fresh ship carries full canvas').toBe('FULL')
    expect(
      telemetry.clrWorld.x === 0 && telemetry.clrWorld.y === 0 && telemetry.clrWorld.z === 0,
      'clrWorld starts at the origin',
    ).toBe(true)
    expect(telemetry.anchorDragging, 'a fresh ship is not dragging its anchor').toBe(false)
    expect(telemetry.rowEffort, 'oars start shipped').toBe(0)
    near(telemetry.rowStamina, 1, 0, 'crew stamina starts full')
    expect(telemetry.rowWinded, 'crew starts rested, not winded').toBe(false)
  })

  test('applyConfig rebuilds the probes live', () => {
    const spec = createScenarioSpec('open-sea')
    const sim = new HelmSim(1, spec, config())
    const probesBefore = sim.probes
    const firstBefore = at(probesBefore, 0, 'probes')
    near(firstBefore.localPos.y, -0.58, 0.000001, 'default probes use the rest draft')
    sim.applyConfig({ rest_depth: 0.4, mass: 6000, preset: 'brigantine' })
    near(sim.config.mass, 6000, 0.001, 'live tuning reaches the sim config')
    near(sim.config.rest_depth, 0.4, 0.000001, 'live tuning keeps the new rest draft')
    const firstAfter = at(sim.probes, 0, 'probes')
    near(firstAfter.localPos.y, -0.4, 0.000001, 'live tuning rebuilds the probes')
  })

  test('identical seeds replay the whole pure simulation bit-identically', () => {
    const spec = createScenarioSpec('squall-waves')
    const cfg = config()
    const simA = new HelmSim(7, spec, cfg)
    const simB = new HelmSim(7, spec, cfg)
    const hullA = spawnHull(spec)
    const hullB = spawnHull(spec)
    const input = new HelmInput()
    input.setValues(0.35, 0, 1, 0, true, false)
    const shipConfig = simA.config
    for (let i = 0; i < 120; i++) {
      advance(simA, hullA, input, shipConfig)
      advance(simB, hullB, input, shipConfig)
    }
    const stateA = simA.serialize()
    const stateB = simB.serialize()
    expect(stateA.tick, 'determinism run advances one tick per step').toBe(120)
    near(stateA.elapsed as number, 2, 0.0001, 'determinism run advances two seconds')
    expect(hashState(stateA), 'identical seeds replay identically').toBe(hashState(stateB))
    const pos = stateA.pos as number[]
    expect(
      Number.isFinite(at(pos, 0, 'pos')) && Number.isFinite(at(pos, 1, 'pos')),
      'replayed state stays finite',
    ).toBe(true)
  })
})
