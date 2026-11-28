import bajaBuggy from './presets/baja-buggy.json'
import driftCoupe from './presets/drift-coupe.json'
import streetGrip from './presets/street-grip.json'
import type {
  DrivingScenarioId,
  VehicleConfig,
  VehiclePresetId,
  VehicleSnapshot,
} from './sim/types.ts'
import { createVehicleSimInstance, type VehicleSim } from './sim/vehicle.ts'

export type {
  ChassisTransform,
  DriveInput,
  DrivingScenarioId,
  ScenarioSpec,
  SurfaceType,
  VehicleConfig,
  VehiclePresetId,
  VehicleSnapshot,
  VehicleTelemetry,
  WheelSpec,
  WheelState,
} from './sim/types.ts'
export type { VehicleSim } from './sim/vehicle.ts'

export const VEHICLE_PRESETS: Record<VehiclePresetId, VehicleConfig> = {
  'street-grip': streetGrip,
  'drift-coupe': driftCoupe,
  'baja-buggy': bajaBuggy,
}

export const SCENARIO_IDS: readonly DrivingScenarioId[] = [
  'proving-ground',
  'ramp-jump',
  'bump-gauntlet',
  'skidpad-drift',
]

export function parseScenarioId(raw: string | null | undefined): DrivingScenarioId {
  if (raw === 'ramp-jump' || raw === 'bump-gauntlet' || raw === 'skidpad-drift') return raw
  return 'proving-ground'
}

export function getPresetConfig(id: VehiclePresetId): VehicleConfig {
  return { ...VEHICLE_PRESETS[id] }
}

export async function createVehicleSim(
  seed = 1,
  scenario: DrivingScenarioId = 'proving-ground',
  config: VehicleConfig = getPresetConfig('street-grip'),
): Promise<VehicleSim> {
  return createVehicleSimInstance(seed, scenario, config)
}

export function serializeVehicleSim(snap: VehicleSnapshot): Record<string, unknown> {
  return {
    seed: snap.seed,
    scenario: snap.scenario,
    preset: snap.preset,
    tick: snap.tick,
    elapsed: Number(snap.elapsed.toFixed(4)),
    pos: {
      x: Number(snap.chassis.pos.x.toFixed(3)),
      y: Number(snap.chassis.pos.y.toFixed(3)),
      z: Number(snap.chassis.pos.z.toFixed(3)),
    },
    speedKmh: Number(snap.telemetry.speedKmh.toFixed(2)),
    forwardSpeedMs: Number(snap.telemetry.forwardSpeedMs.toFixed(3)),
    rpm: Math.round(snap.telemetry.rpm),
    gear: snap.telemetry.gear,
    direction: snap.telemetry.direction,
    driftAngleDeg: Number(snap.telemetry.driftAngleDeg.toFixed(1)),
    groundedWheels: snap.telemetry.groundedWheels,
    airborne: snap.telemetry.airborne,
    wheels: snap.wheels.map((w) => ({
      id: w.id,
      grounded: w.grounded,
      compression: Number(w.compression.toFixed(3)),
      normalForce: Math.round(w.normalForce),
      slip: Number(w.combinedSlip.toFixed(2)),
      surface: w.surface,
    })),
  }
}
