import brigantine from './presets/brigantine.json'
import galleon from './presets/galleon.json'
import sloop from './presets/sloop.json'
import { HelmSim } from './sim/helm-sim.ts'
import { createScenarioSpec, SCENARIO_IDS } from './sim/scenarios.ts'
import type { ScenarioId, ScenarioSpec, ShipConfig, ShipPresetId } from './sim/types.ts'

export {
  applyBuoyancy,
  BOW_SLAM_MIN_DEPTH,
  BOW_SLAM_MIN_ENTRY,
  BOW_SLAM_RAPID_ENTRY,
  buildProbes,
  DAMPING_CAP,
  effectiveGm,
  GROUND_FRICTION_REEF,
  GROUND_FRICTION_SAND,
  GROUND_STIFF_SCALE,
  MAX_DEPTH_FACTOR,
  PROBE_COUNT,
  PROBE_X2_SUM,
  probeXScale,
  SQUAT_COEFF,
  SQUAT_MAX_FORCE_FRAC,
} from './sim/buoyancy.ts'
export * from './sim/currents.ts'
export * from './sim/gunnery.ts'
export * from './sim/helm-hold.ts'
export { BOW_SLAM_COUNT_THRESHOLD, HelmSim, ROLL_RATE_BLEND } from './sim/helm-sim.ts'
export {
  ANCHOR_CATENARY_REACH,
  ANCHOR_CATENARY_SOFT,
  ANCHOR_DRAG_WALK_SPEED,
  ANCHOR_KINETIC_RATIO,
  ANCHOR_LEVER,
  ANCHOR_SCOPE_FACTOR,
  ANCHOR_SCOPE_MAX,
  ANCHOR_SCOPE_MIN,
  ARENA_PUSH_SCALE,
  applyHydrodynamics,
  CLR_BLEND_SPEED,
  DRAG_CAP,
  KEEL_CROSSFLOW_CD,
  KEEL_DEPTH_RATIO,
  KEEL_HEEL_EXP,
  KEEL_OSWALD,
  KEEL_STALL_DEG,
  RHO_WATER,
  RUDDER_AR,
  RUDDER_CD0,
  RUDDER_CL_MAX,
  RUDDER_CL_SLOPE,
  RUDDER_DEPTH_RATIO,
  RUDDER_LEVER_RATIO,
  RUDDER_OSWALD,
  RUDDER_STALL_DEG,
} from './sim/hydrodynamics.ts'
export * from './sim/island-shape.ts'
export * from './sim/math.ts'
export * from './sim/rowing.ts'
export * from './sim/sails.ts'
export * from './sim/scenarios.ts'
export * from './sim/seabed.ts'
export * from './sim/types.ts'
export type {
  WaveShaderDetail,
  WaveShaderPayload,
  WaveShaderWave,
} from './sim/waves.ts'
export {
  BASE_AMPS,
  BASE_QS,
  baseAmp,
  baseQ,
  buildParams,
  buildWaveShaderPayload,
  DETAIL_DIRS,
  DETAIL_HARMONICS,
  DETAIL_SLOPES,
  DETAIL_STEEPNESS_CAP,
  DIRS,
  dir,
  effectiveAmp,
  effectiveSeaState,
  evalForward,
  FOAM_HARMONIC,
  HARMONICS,
  harmonic,
  harmonicOmega,
  JACOBIAN_LIMIT,
  MAX_STEEPNESS,
  MOTTLE_HARMONIC,
  NEWTON_MIN_DET,
  NEWTON_STEPS,
  omega,
  PARAM_STRIDE,
  PENNANT_HARMONICS,
  qScale,
  SAIL_FLUTTER_HARMONIC,
  sampleFast,
  sampleSurface,
  WAVE_COUNT,
  WAVE_LOOP_PERIOD,
  wavelength,
  waveNumber,
  wrapTime,
} from './sim/waves.ts'

export { SCENARIO_IDS }

export const SHIP_PRESETS: Record<ShipPresetId, ShipConfig> = {
  sloop,
  brigantine,
  galleon,
}

export const PRESET_IDS: readonly ShipPresetId[] = ['sloop', 'brigantine', 'galleon']

export function getPresetConfig(id: ShipPresetId): ShipConfig {
  return { ...SHIP_PRESETS[id] }
}

export function parseScenarioId(raw: string | null | undefined): ScenarioId {
  if (raw === 'upwind-tack' || raw === 'squall-waves' || raw === 'cove-lee' || raw === 'sandbar') {
    return raw
  }
  return 'open-sea'
}

export function createHelmSim(
  seed: number,
  scenario: ScenarioId | ScenarioSpec = 'open-sea',
  config: ShipConfig = getPresetConfig('sloop'),
): HelmSim {
  const spec = typeof scenario === 'string' ? createScenarioSpec(scenario) : scenario
  return new HelmSim(seed, spec, config)
}
