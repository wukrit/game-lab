import { describe, expect, test } from 'bun:test'
import { hashState } from '@lab/core'
import { createSim, serializeSim, stepSim } from '../src/sim.ts'
import tuning from '../src/tuning.json'

describe('minimal-3d sim', () => {
  test('is deterministic across identical seeded runs', () => {
    const run = () => {
      const ctx = createSim(42, 'default', tuning)
      for (let i = 0; i < 120; i++) {
        stepSim(ctx, { moveX: i < 60 ? 1 : -0.5, moveZ: -1 }, 1 / 60, tuning)
      }
      return hashState(serializeSim(ctx.state))
    }
    expect(run()).toBe(run())
  })

  test('scores when reaching a close target', () => {
    const ctx = createSim(7, 'close-target', tuning)
    for (let i = 0; i < 60; i++) {
      stepSim(ctx, { moveX: 0, moveZ: -1 }, 1 / 60, tuning)
    }
    expect(ctx.state.score).toBeGreaterThanOrEqual(1)
  })
})
