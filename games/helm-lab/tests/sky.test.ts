import { describe, expect, test } from 'bun:test'
import { getCloudMap, skyStorm } from '../src/shaders/sky.ts'
import { createScenarioSpec, SCENARIO_IDS } from '../src/sim/scenarios.ts'

/**
 * Procedural sky contract: the storm curve that drives every mood uniform, and the shared cloud
 * atlas (dimensions, wrap/filter/colour-space, determinism, per-channel variance and tileability).
 *
 * The atlas is a module-scope singleton outside `ResourceScope` (docs/GOTCHAS.md:25), so the
 * identity test is the "never rebuilt on reset" contract, not just a caching detail.
 */

const EXPECTED_WIDTH = 512
const EXPECTED_HEIGHT = 256

/** The atlas pixels, narrowed from Three's `ArrayBufferView | null` image data. */
function cloudData(map = getCloudMap()): Uint8Array {
  const data = map.image.data
  if (data === null) throw new Error('cloud atlas image data is missing')
  return data as Uint8Array
}

function stableHash(values: Uint8Array): string {
  let hash = 0x811c9dc5
  for (let i = 0; i < values.length; i++) {
    hash ^= values[i] ?? 0
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}

/** The design formula, written out independently of the implementation. */
function referenceStorm(seaState: number, windSpeedMs: number): number {
  const step = (edge0: number, edge1: number, x: number): number => {
    const t = Math.min(Math.max((x - edge0) / (edge1 - edge0), 0), 1)
    return t * t * (3 - 2 * t)
  }
  const raw = 0.62 * step(0.9, 1.85, seaState) + 0.38 * step(10.5, 15.5, windSpeedMs)
  return Math.min(Math.max(raw, 0), 1)
}

interface ChannelStats {
  min: number
  max: number
  mean: number
  sd: number
  zeros: number
  full: number
}

function channelStats(data: Uint8Array, offset: number): ChannelStats {
  let min = 255
  let max = 0
  let sum = 0
  let sumSq = 0
  let zeros = 0
  let full = 0
  const count = data.length / 4
  for (let i = 0; i < count; i++) {
    const value = data[i * 4 + offset] ?? 0
    sum += value
    sumSq += value * value
    if (value < min) min = value
    if (value > max) max = value
    if (value === 0) zeros++
    if (value === 255) full++
  }
  const mean = sum / count
  return {
    min,
    max,
    mean,
    sd: Math.sqrt(Math.max(sumSq / count - mean * mean, 0)),
    zeros: zeros / count,
    full: full / count,
  }
}

describe('skyStorm', () => {
  test('is bounded and finite across every authored scenario', () => {
    for (const id of SCENARIO_IDS) {
      const spec = createScenarioSpec(id)
      const storm = skyStorm(spec.seaState, spec.windSpeedMs)
      expect(Number.isFinite(storm), `${id} storm must be finite`).toBe(true)
      expect(storm, `${id} storm >= 0`).toBeGreaterThanOrEqual(0)
      expect(storm, `${id} storm <= 1`).toBeLessThanOrEqual(1)
    }
  })

  test('reads calm in the trade-wind scenarios and near-full in the squall', () => {
    const calm = createScenarioSpec('open-sea')
    const sandbar = createScenarioSpec('sandbar')
    const cove = createScenarioSpec('cove-lee')
    const squall = createScenarioSpec('squall-waves')

    expect(skyStorm(sandbar.seaState, sandbar.windSpeedMs)).toBe(0)
    expect(skyStorm(cove.seaState, cove.windSpeedMs)).toBeLessThan(0.05)
    // Cruising wind is below the wind knee, so only the sea-state term contributes.
    expect(skyStorm(calm.seaState, calm.windSpeedMs)).toBeLessThan(0.05)
    expect(skyStorm(squall.seaState, squall.windSpeedMs)).toBeGreaterThan(0.9)
  })

  test('matches the authored formula across the whole domain', () => {
    for (let seaState = -0.5; seaState <= 2.5; seaState += 0.1) {
      for (let wind = 0; wind <= 25; wind += 0.5) {
        expect(skyStorm(seaState, wind)).toBeCloseTo(referenceStorm(seaState, wind), 12)
      }
    }
  })

  test('is monotonic in both sea state and wind speed', () => {
    let previousSea = -1
    for (let seaState = 0; seaState <= 2.2; seaState += 0.05) {
      const value = skyStorm(seaState, 10.5)
      expect(value).toBeGreaterThanOrEqual(previousSea)
      previousSea = value
    }

    let previousWind = -1
    for (let wind = 0; wind <= 22; wind += 0.25) {
      const value = skyStorm(1, wind)
      expect(value).toBeGreaterThanOrEqual(previousWind)
      previousWind = value
    }
  })

  test('clamps to [0, 1] outside the authored domain', () => {
    expect(skyStorm(-10, -40)).toBe(0)
    expect(skyStorm(0, 0)).toBe(0)
    expect(skyStorm(10, 120)).toBe(1)
    expect(skyStorm(1000, 1000)).toBe(1)
    expect(Number.isFinite(skyStorm(Number.MAX_SAFE_INTEGER, -Number.MAX_SAFE_INTEGER))).toBe(true)
  })
})

describe('getCloudMap', () => {
  test('is a 512x256 RGBA8 texture with repeat wrapping and no mips', () => {
    const map = getCloudMap()
    expect(map.image.width).toBe(EXPECTED_WIDTH)
    expect(map.image.height).toBe(EXPECTED_HEIGHT)
    expect(cloudData(map).length).toBe(EXPECTED_WIDTH * EXPECTED_HEIGHT * 4)
    expect(map.wrapS).toBe(1000) // RepeatWrapping
    expect(map.wrapT).toBe(1000)
    expect(map.generateMipmaps).toBe(false)
    expect(map.minFilter).toBe(map.magFilter)
    // NoColorSpace is the empty string in Three r187; every other space is a named string.
    expect(map.colorSpace).toBe('')
  })

  test('is a module-scope singleton that is never rebuilt', () => {
    const first = getCloudMap()
    const second = getCloudMap()
    expect(second).toBe(first)
    expect(getCloudMap()).toBe(first)
    // Deterministic bake: reading the same atlas twice yields byte-identical data.
    const data = cloudData(first)
    const snapshot = Uint8Array.from(data)
    expect(stableHash(snapshot)).toBe(stableHash(cloudData(first)))
    expect(cloudData(first)).toEqual(snapshot)
  })

  test('alpha is fully opaque', () => {
    const data = cloudData()
    const alpha = channelStats(data, 3)
    expect(alpha.min).toBe(255)
    expect(alpha.max).toBe(255)
    expect(alpha.mean).toBe(255)
  })

  test('cumulus coverage has plump cores and clear sky gaps', () => {
    const red = channelStats(cloudData(), 0)
    expect(red.min).toBeGreaterThanOrEqual(0)
    expect(red.max).toBeLessThanOrEqual(255)
    // Healthy spread: the field must not be flat or a single pale value.
    expect(red.sd).toBeGreaterThan(40)
    expect(red.max - red.min).toBeGreaterThan(180)
    // Both ends exist: solid overcast cores and genuinely empty sky.
    expect(red.zeros).toBeGreaterThan(0.004)
    expect(red.full).toBeGreaterThan(0.02)
    expect(red.mean).toBeGreaterThan(90)
    expect(red.mean).toBeLessThan(165)
  })

  test('cirrus is softer and billow detail is fine-grained but present', () => {
    const data = cloudData()
    const green = channelStats(data, 1)
    const blue = channelStats(data, 2)

    // Cirrus: stretched, softer contrast than the cumulus field.
    expect(green.sd).toBeGreaterThan(10)
    expect(green.sd).toBeLessThan(70)
    expect(green.min).toBeGreaterThan(0)
    expect(green.max).toBeLessThan(255)
    // Billow: enough range for three cel bands.
    expect(blue.sd).toBeGreaterThan(20)
    expect(blue.max - blue.min).toBeGreaterThan(150)
  })

  test('tiles seamlessly on both axes', () => {
    const map = getCloudMap()
    const data = cloudData(map)
    const width = map.image.width
    const height = map.image.height
    const channel = 0

    const columnGap = (a: number, b: number): number => {
      let sum = 0
      for (let y = 0; y < height; y++) {
        sum += Math.abs(
          (data[(y * width + a) * 4 + channel] ?? 0) - (data[(y * width + b) * 4 + channel] ?? 0),
        )
      }
      return sum / height
    }
    const rowGap = (a: number, b: number): number => {
      let sum = 0
      for (let x = 0; x < width; x++) {
        sum += Math.abs(
          (data[(a * width + x) * 4 + channel] ?? 0) - (data[(b * width + x) * 4 + channel] ?? 0),
        )
      }
      return sum / width
    }

    // The wrap seam must look like any interior adjacent pair, not like a random edge.
    const interiorColumn = columnGap(100, 101)
    const interiorRow = rowGap(127, 128)
    expect(columnGap(width - 1, 0)).toBeLessThanOrEqual(interiorColumn * 3 + 1)
    expect(rowGap(height - 1, 0)).toBeLessThanOrEqual(interiorRow * 3 + 1)
  })
})
