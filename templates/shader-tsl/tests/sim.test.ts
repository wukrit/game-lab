import { describe, expect, test } from 'bun:test'
import { createShaderSim, stepShaderSim } from '../src/sim.ts'

describe('shader-tsl sim', () => {
  test('advances elapsed time deterministically', () => {
    const sim = createShaderSim(1, 'default', 1.5)
    for (let i = 0; i < 60; i++) {
      stepShaderSim(sim, 1 / 60)
    }
    expect(sim.tick).toBe(60)
    expect(sim.elapsed).toBeCloseTo(2.5, 4)
  })
})
