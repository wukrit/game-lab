import { describe, expect, test } from 'bun:test'
import { hashState } from '@lab/core'
import { rotateVec3ByQuat } from '../src/sim/math.ts'
import { createVehicleSim, getPresetConfig, serializeVehicleSim } from '../src/sim.ts'

const DT = 1 / 60

describe('apex-lab handling, jumps, and determinism', () => {
  test('4. steady-state cornering turns cleanly without flipping', async () => {
    const sim = await createVehicleSim(1, 'skidpad-drift', getPresetConfig('street-grip'))
    let snap = sim.getSnapshot()
    let minUpY = 1

    for (let i = 0; i < 180; i++) {
      snap = sim.step({ steer: -0.85, throttle: 0.75, brake: 0, handbrake: 0 }, DT)
      const up = rotateVec3ByQuat({ x: 0, y: 1, z: 0 }, snap.chassis.quat)
      if (up.y < minUpY) minUpY = up.y
    }

    expect(minUpY).toBeGreaterThan(0.85) // No rollover
    expect(snap.chassis.pos.x).toBeLessThan(-2.0) // Turned left (-X)
    expect(Number.isFinite(snap.telemetry.speedMs)).toBe(true)
    sim.dispose()
  })

  test('5. ramp jump goes airborne with drooped wheels and lands without tunneling', async () => {
    const sim = await createVehicleSim(1, 'ramp-jump', getPresetConfig('baja-buggy'))
    let sawAirborne = false
    let landedAfterAir = false
    let minY = 999

    for (let i = 0; i < 240; i++) {
      const snap = sim.step({ steer: 0, throttle: i < 120 ? 1 : 0.2, brake: 0, handbrake: 0 }, DT)
      if (snap.chassis.pos.y < minY) minY = snap.chassis.pos.y
      if (snap.telemetry.airborne) {
        sawAirborne = true
      } else if (sawAirborne && snap.telemetry.groundedWheels >= 2) {
        landedAfterAir = true
      }
    }

    expect(sawAirborne).toBe(true)
    expect(landedAfterAir).toBe(true)
    expect(minY).toBeGreaterThan(0.1) // Never tunneled through ground
    sim.dispose()
  })

  test('6. simulation is deterministic across identical seeded runs', async () => {
    const run = async () => {
      const sim = await createVehicleSim(42, 'proving-ground', getPresetConfig('drift-coupe'))
      let snap = sim.getSnapshot()
      for (let i = 0; i < 180; i++) {
        snap = sim.step(
          {
            steer: i > 60 ? -0.7 : 0,
            throttle: i < 150 ? 1 : 0,
            brake: i >= 150 ? 0.8 : 0,
            handbrake: i > 80 && i < 105 ? 1 : 0,
          },
          DT,
        )
      }
      const hash = hashState(serializeVehicleSim(snap))
      sim.dispose()
      return hash
    }

    expect(await run()).toBe(await run())
  })
})
