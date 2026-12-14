import { describe, expect, test } from 'bun:test'
import { HelmSim } from '../src/sim/helm-sim.ts'
import { vec3 } from '../src/sim/math.ts'
import { SHADOW_MIN, windShadowFactor } from '../src/sim/sails.ts'
import { createScenarioSpec } from '../src/sim/scenarios.ts'
import { createShipConfig, IslandSpec, MS_TO_KNOTS } from '../src/sim/types.ts'
import {
  DAY_SECONDS,
  FRONT_SPEED,
  Weather,
  WeatherSample,
  weatherKind,
} from '../src/sim/weather.ts'

function voyage(seed = 1) {
  return new Weather(seed, createScenarioSpec('open-sea'))
}

describe('Helm Lab weather', () => {
  test('a fresh open-sea launch starts in comfortable trades', () => {
    for (const seed of [1, 2, 19, 1024, 0xfafa3151]) {
      const sim = new HelmSim(seed, createScenarioSpec('open-sea'), createShipConfig())
      expect(sim.telemetry.trueWindSpeedKnots).toBeCloseTo(7.8 * MS_TO_KNOTS)
      expect(sim.weather.local.rain).toBe(0)
    }
  })

  test('Twin Stack returns to open air smoothly over the last two radii', () => {
    const stack = new IslandSpec()
    stack.radius = 14
    const lee = (x: number) => windShadowFactor(vec3(x, 0, 0), vec3(1, 0, 0), [stack])
    expect(lee(42)).toBeCloseTo(SHADOW_MIN)
    expect(lee(56)).toBeCloseTo((1 + SHADOW_MIN) / 2)
    expect(lee(70)).toBe(1)
    expect(lee(70.1) - lee(69.9)).toBeLessThan(0.001)
    for (let x = 42; x < 70; x += 0.5) expect(lee(x + 0.5)).toBeGreaterThan(lee(x))
  })

  test('the event distribution gives clear, clouds, rain, mist and storms the intended weights', () => {
    const draws = Array.from({ length: 100 }, (_, i) => weatherKind((i + 0.5) / 100))
    expect(
      ['clear', 'cloudy', 'shower', 'mist', 'storm'].map(
        (k) => draws.filter((v) => v === k).length,
      ),
    ).toEqual([45, 25, 15, 8, 7])
  })

  test('sampling distant water cannot change the next local forecast', () => {
    const a = voyage(863),
      b = voyage(863),
      other = voyage(456)
    let different = false
    for (const t of [0, 23, 144, 628, 913, 1333]) {
      a.sample(180, -98, t + 4, new WeatherSample())
      const local = a.sample(12, 87, t, a.local)
      expect(local).toEqual(b.sample(12, 87, t, b.local))
      different ||= local.windScale !== other.sample(12, 87, t, other.local).windScale
    }
    expect(different).toBe(true)
  })

  test('a shower travels with the trades and has a dry flank', () => {
    const w = voyage()
    const at = w.sample(0, 40, 38, new WeatherSample())
    expect(at.rain).toBeGreaterThan(0.4)
    const distance = FRONT_SPEED * 6
    const downwind = w.sample(w.east * distance, 40 + w.south * distance, 44, new WeatherSample())
    expect(downwind.rain).toBeCloseTo(at.rain, 9)
    expect(downwind.cloud).toBeCloseTo(at.cloud, 9)
    expect(downwind.gust).toBeCloseTo(at.gust, 9)
    let driest = 1
    for (let offset = -350; offset <= 350; offset += 25) {
      const beside = w.sample(-w.south * offset, 40 + w.east * offset, 38, w.local)
      driest = Math.min(driest, beside.rain)
    }
    expect(driest).toBe(0)
  })

  test('long sails get gradual changes and a soft upper limit even in a storm', () => {
    let cruise = 0,
      total = 0,
      maxChange = 0,
      maxWind = 0
    for (let seed = 1; seed <= 40; seed++) {
      const w = voyage(seed)
      let prev = 7.8 * MS_TO_KNOTS
      for (let t = 0; t < DAY_SECONDS; t += 0.5) {
        const wind = 7.8 * MS_TO_KNOTS * w.sample(0, 40, t, w.local).windScale
        maxChange = Math.max(maxChange, Math.abs(wind - prev))
        maxWind = Math.max(maxWind, wind)
        if (wind >= 12 && wind <= 17) cruise++
        total++
        prev = wind
      }
    }
    expect(maxChange).toBeLessThan(0.8)
    expect(maxWind).toBeLessThan(19.3)
    expect(cruise / total).toBeGreaterThan(0.85)
  })

  test('the rough-water scenario has rain, unique flashes and a positive thunder delay', () => {
    const w = new Weather(27, createScenarioSpec('squall-waves'))
    const ids = new Set<number>()
    let wet = true,
      delay = true
    for (let i = 0; i < 60 * 51; i++) {
      const a = w.sample(-110, 345, i / 60, w.local)
      wet &&= a.rain === 1
      if (a.flash > 0) {
        ids.add(a.lightningId)
        delay &&= a.thunderDelay > 1 && a.thunderDelay < 4
      }
    }
    expect(wet && delay).toBe(true)
    expect([...ids]).toEqual([0, 1, 2])
  })

  test('players can stop the daylight cycle and override the weather independently', () => {
    const w = voyage()
    expect(w.sample(0, 0, DAY_SECONDS, w.local).hour).toBe(11)
    w.fixedHour = 22
    w.mode = 'storm'
    expect(w.sample(0, 0, 99, w.local).hour).toBe(22)
    expect(w.sample(500, 200, 560, w.local).rain).toBe(1)
    w.mode = 'clear'
    expect(w.sample(0, 0, 560, w.local).rain).toBe(0)
    expect(w.local.hour).toBe(22)
  })
})
