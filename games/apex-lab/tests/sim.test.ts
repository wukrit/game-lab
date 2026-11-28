import { describe, expect, test } from 'bun:test'
import { createVehicleSim, getPresetConfig } from '../src/sim.ts'

const DT = 1 / 60
const IDLE = { steer: 0, throttle: 0, brake: 0, handbrake: 0 }

describe('apex-lab core vehicle physics', () => {
  test('1. suspension settles cleanly at rest without NaN or jitter', async () => {
    const sim = await createVehicleSim(1, 'proving-ground', getPresetConfig('street-grip'))
    let snap = sim.getSnapshot()
    for (let i = 0; i < 240; i++) {
      snap = sim.step(IDLE, DT)
    }

    expect(Number.isFinite(snap.chassis.pos.y)).toBe(true)
    expect(snap.chassis.pos.y).toBeGreaterThan(0.25)
    expect(snap.chassis.pos.y).toBeLessThan(1.2)
    expect(snap.telemetry.groundedWheels).toBe(4)
    expect(snap.telemetry.speedMs).toBeLessThan(0.08)
    sim.dispose()
  })

  test('2. accelerates cleanly through gears under full throttle', async () => {
    const sim = await createVehicleSim(1, 'proving-ground', getPresetConfig('street-grip'))
    // Let suspension settle briefly
    for (let i = 0; i < 30; i++) sim.step(IDLE, DT)

    let snap = sim.getSnapshot()
    for (let i = 0; i < 300; i++) {
      snap = sim.step({ steer: 0, throttle: 1, brake: 0, handbrake: 0 }, DT)
    }

    expect(snap.telemetry.speedKmh).toBeGreaterThan(85)
    expect(snap.telemetry.gear).toBeGreaterThanOrEqual(2)
    expect(Math.abs(snap.chassis.pos.x)).toBeLessThan(1.5)
    sim.dispose()
  })

  test('3. brakes to a stop and smoothly transitions to reverse after dwell', async () => {
    const sim = await createVehicleSim(1, 'proving-ground', getPresetConfig('street-grip'))
    for (let i = 0; i < 20; i++) sim.step(IDLE, DT)

    // Accelerate first
    let snap = sim.getSnapshot()
    for (let i = 0; i < 120; i++) {
      snap = sim.step({ steer: 0, throttle: 1, brake: 0, handbrake: 0 }, DT)
    }
    expect(snap.telemetry.forwardSpeedMs).toBeGreaterThan(10)

    // Brake to standstill
    for (let i = 0; i < 150; i++) {
      snap = sim.step({ steer: 0, throttle: 0, brake: 1, handbrake: 0 }, DT)
      if (snap.telemetry.forwardSpeedMs < 0.35) break
    }
    expect(snap.telemetry.forwardSpeedMs).toBeLessThan(0.6)

    // Continue holding brake past 0.18s dwell -> enters REV and drives backward
    for (let i = 0; i < 90; i++) {
      snap = sim.step({ steer: 0, throttle: 0, brake: 1, handbrake: 0 }, DT)
    }
    expect(snap.telemetry.direction).toBe('REV')
    expect(snap.telemetry.forwardSpeedMs).toBeLessThan(-2.0)
    sim.dispose()
  })
})
