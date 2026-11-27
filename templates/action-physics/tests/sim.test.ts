import { describe, expect, test } from 'bun:test'
import { hashState } from '@lab/core'
import { createPhysicsSim } from '../src/sim.ts'
import tuning from '../src/tuning.json'

describe('action-physics sim', () => {
  test('steps cleanly and is deterministic for the same seed', async () => {
    const run = async () => {
      const sim = await createPhysicsSim(12, 'default', tuning)
      for (let i = 0; i < 60; i++) {
        sim.step({ moveX: 0, moveZ: -1, jump: i === 5 }, 1 / 60, tuning)
      }
      const hash = hashState(sim.serialize())
      sim.dispose()
      return hash
    }
    expect(await run()).toBe(await run())
  })
})
