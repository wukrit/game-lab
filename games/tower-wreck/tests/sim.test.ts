import { describe, expect, test } from 'bun:test'
import { hashState } from '@lab/core'
import { createTowerSim } from '../src/sim.ts'
import tuning from '../src/tuning.json'

describe('tower-wreck sim', () => {
  test('is deterministic across identical seeded runs', async () => {
    const run = async () => {
      const sim = await createTowerSim(12, 'default', tuning)
      for (let i = 0; i < 90; i++) {
        sim.step({ moveX: 0, moveZ: -1, dash: i === 10 }, 1 / 60, tuning)
      }
      const hash = hashState(sim.serialize())
      sim.dispose()
      return hash
    }
    expect(await run()).toBe(await run())
  })

  test('dash smashes into the tower and scores points', async () => {
    const sim = await createTowerSim(1, 'default', tuning)
    for (let i = 0; i < 120; i++) {
      sim.step({ moveX: 0, moveZ: -1, dash: i === 5 || i === 65 }, 1 / 60, tuning)
    }
    expect(sim.knockedCount).toBeGreaterThan(0)
    expect(sim.score).toBeGreaterThan(0)
    sim.dispose()
  })
})
