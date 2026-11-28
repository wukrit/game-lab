import { describe, expect, test } from 'bun:test'
import { createPrismSim, getLookPreset, stepPrismSim } from '../src/sim.ts'

describe('prism-lab sim', () => {
  test('cycles through all 4 TSL looks and decays shockwave pulse deterministically', () => {
    const sim = createPrismSim(1, 'default', 0)
    expect(getLookPreset(sim)).toBe('iridescent')

    stepPrismSim(sim, { cycleLook: true, triggerPulse: true }, 1 / 60)
    expect(getLookPreset(sim)).toBe('toon')
    expect(sim.pulse).toBe(1)
    expect(sim.pulseCount).toBe(1)

    for (let i = 0; i < 60; i++) {
      stepPrismSim(sim, {}, 1 / 60)
    }
    expect(sim.pulse).toBe(0)
    expect(sim.elapsed).toBeCloseTo(61 / 60, 4)
  })
})
