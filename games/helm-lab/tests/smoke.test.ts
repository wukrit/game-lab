import { describe, expect, test } from 'bun:test'
import { getSmokeMap } from '../src/shaders/smoke.ts'

/**
 * Procedural smoke atlas contract: dimensions, sampler state, module-scope singleton identity,
 * opaque alpha, per-channel variance, the frequency ladder (lobes -> wisp -> grain) and seamless
 * tiling on both axes.
 *
 * The atlas lives outside `ResourceScope` (docs/GOTCHAS.md:25), so the identity test is the
 * "never rebuilt on reset" contract, not just a caching detail.
 */

const EXPECTED_SIZE = 256

/** The atlas pixels, narrowed from Three's `ArrayBufferView | null` image data. */
function smokeData(map = getSmokeMap()): Uint8Array {
  const data = map.image.data
  if (data === null) throw new Error('smoke atlas image data is missing')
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

/** Mean absolute difference between horizontally (or vertically) adjacent texels. */
function neighborDelta(data: Uint8Array, channel: number, horizontal: boolean): number {
  const size = EXPECTED_SIZE
  let sum = 0
  let count = 0
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size - 1; x++) {
      const a = (y * size + x) * 4 + channel
      const b = horizontal ? (y * size + x + 1) * 4 + channel : ((y + 1) * size + x) * 4 + channel
      sum += Math.abs((data[a] ?? 0) - (data[b] ?? 0))
      count++
    }
  }
  return sum / count
}

/** Mean absolute difference across the wrap seam, per axis. */
function seamDelta(data: Uint8Array, channel: number, horizontal: boolean): number {
  const size = EXPECTED_SIZE
  let sum = 0
  for (let i = 0; i < size; i++) {
    const a = horizontal
      ? (i * size + size - 1) * 4 + channel
      : ((size - 1) * size + i) * 4 + channel
    const b = horizontal ? i * size * 4 + channel : i * 4 + channel
    sum += Math.abs((data[a] ?? 0) - (data[b] ?? 0))
  }
  return sum / size
}

describe('getSmokeMap', () => {
  test('is a 256x256 RGBA8 texture with repeat wrapping and no mips', () => {
    const map = getSmokeMap()
    expect(map.image.width).toBe(EXPECTED_SIZE)
    expect(map.image.height).toBe(EXPECTED_SIZE)
    expect(smokeData(map).length).toBe(EXPECTED_SIZE * EXPECTED_SIZE * 4)
    expect(map.wrapS).toBe(1000) // RepeatWrapping
    expect(map.wrapT).toBe(1000)
    expect(map.generateMipmaps).toBe(false)
    expect(map.minFilter).toBe(map.magFilter)
    // NoColorSpace is the empty string in Three r187; every other space is a named string.
    expect(map.colorSpace).toBe('')
  })

  test('is a module-scope singleton that is never rebuilt', () => {
    const first = getSmokeMap()
    const second = getSmokeMap()
    expect(second).toBe(first)
    expect(getSmokeMap()).toBe(first)
    // Deterministic bake: reading the same atlas twice yields byte-identical data.
    const data = smokeData(first)
    const snapshot = Uint8Array.from(data)
    expect(stableHash(snapshot)).toBe(stableHash(smokeData(first)))
    expect(smokeData(first)).toEqual(snapshot)
  })

  test('alpha is fully opaque', () => {
    const alpha = channelStats(smokeData(), 3)
    expect(alpha.min).toBe(255)
    expect(alpha.max).toBe(255)
    expect(alpha.mean).toBe(255)
  })

  test('every channel carries real painted variation', () => {
    const data = smokeData()
    const red = channelStats(data, 0)
    const green = channelStats(data, 1)
    const blue = channelStats(data, 2)
    for (const [name, stats] of [
      ['R', red],
      ['G', green],
      ['B', blue],
    ] as const) {
      expect(stats.min, `${name} min >= 0`).toBeGreaterThanOrEqual(0)
      expect(stats.max, `${name} max <= 255`).toBeLessThanOrEqual(255)
      expect(stats.sd, `${name} must not be flat`).toBeGreaterThan(20)
      expect(stats.max - stats.min, `${name} must span real range`).toBeGreaterThan(90)
      expect(stats.mean, `${name} mean stays mid-band`).toBeGreaterThan(90)
      expect(stats.mean, `${name} mean stays mid-band`).toBeLessThan(190)
    }
    // The lobe channel drives the silhouette, so it must keep both plump cores and carved gaps.
    expect(red.max - red.min).toBeGreaterThan(150)
    expect(red.zeros + red.full).toBeGreaterThan(0)
  })

  test('the frequency ladder is lobes < wisp < grain', () => {
    const data = smokeData()
    const redH = neighborDelta(data, 0, true)
    const greenH = neighborDelta(data, 1, true)
    const blueH = neighborDelta(data, 2, true)
    // 3/6/12 lattices are much smoother than 6/12/24, which are smoother than 12/24/48.
    expect(redH).toBeLessThan(greenH)
    expect(greenH).toBeLessThan(blueH)
    const redV = neighborDelta(data, 0, false)
    const greenV = neighborDelta(data, 1, false)
    const blueV = neighborDelta(data, 2, false)
    expect(redV).toBeLessThan(greenV)
    expect(greenV).toBeLessThan(blueV)
  })

  test('tiles seamlessly on both axes in every channel', () => {
    const data = smokeData()
    for (let channel = 0; channel < 3; channel++) {
      const interiorColumn = neighborDelta(data, channel, true)
      const interiorRow = neighborDelta(data, channel, false)
      // The wrap seam must look like any interior adjacent pair, not like a random edge.
      expect(seamDelta(data, channel, true)).toBeLessThanOrEqual(interiorColumn * 3 + 1)
      expect(seamDelta(data, channel, false)).toBeLessThanOrEqual(interiorRow * 3 + 1)
    }
  })
})
