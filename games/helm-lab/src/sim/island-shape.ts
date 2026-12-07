import { clampInt, scaleVec4, vec2, vec4 } from './math.ts'
import type { IslandSpec, Vec2, Vec4 } from './types.ts'

/**
 * Irregular island coastlines, shared by every tier that needs to know where rock is.
 *
 * The coastline is a circle bent by four low harmonics:
 * `F(a) = 1 + amp.x sin(2a + ph.x) + amp.y sin(3a + ph.y) + amp.z sin(4a + ph.z) +
 * amp.w sin(5a + ph.w)`, scaling every radius along the bearing `a = atan2(dz, dx)`.
 */

/** Total harmonic amplitude cap: F stays within [1 - 0.34, 1 + 0.34]. */
export const MAX_AMP_SUM = 0.34
/** Harmonic orders packed in `lobeAmp` / `lobePhase` (x, y, z, w). */
export const ORDERS: Vec4 = vec4(2, 3, 4, 5)

const DEFAULT_AMP_RANGE: Vec2 = vec2(0.1, 0.18)

/** Per-kind coastline character: (min amp sum, max amp sum). */
export const KIND_AMP_RANGE: Record<string, Vec2> = {
  stack: vec2(0.06, 0.12),
  crag: vec2(0.2, 0.3),
  isle: vec2(0.22, 0.32),
  cay: vec2(0.14, 0.24),
}

function imul32(a: number, b: number): number {
  return Math.imul(a >>> 0, b >>> 0) >>> 0
}

/**
 * Exact port of `addons/lab_core/lab_rng.gd`: deterministic Mulberry32. Used only to generate
 * island coastlines, but the sequence must match Godot byte for byte.
 */
export class LabRng {
  private state: number

  constructor(seedValue = 1) {
    this.state = seedValue >>> 0
  }

  nextUint32(): number {
    this.state = (this.state + 0x6d2b79f5) >>> 0
    let t = imul32((this.state ^ (this.state >>> 15)) >>> 0, (1 | this.state) >>> 0)
    t = (((t + imul32((t ^ (t >>> 7)) >>> 0, (61 | t) >>> 0)) >>> 0) ^ t) >>> 0
    t = (t ^ (t >>> 14)) >>> 0
    return t >>> 0
  }

  nextFloat(): number {
    return this.nextUint32() / 4294967296
  }

  rangeFloat(minValue: number, maxValue: number): number {
    return minValue + this.nextFloat() * (maxValue - minValue)
  }

  rangeInt(minValue: number, maxValue: number): number {
    return Math.floor(minValue + this.nextFloat() * (maxValue - minValue + 1))
  }

  chance(probability: number): boolean {
    return this.nextFloat() < probability
  }

  pick<T>(items: readonly T[]): T | null {
    if (items.length === 0) return null
    const index = clampInt(Math.floor(this.nextFloat() * items.length), 0, items.length - 1)
    return items[index] ?? null
  }
}

/** Shore factor along a bearing `angle` (radians, `atan2(dz, dx)`). */
export function factor(island: IslandSpec, angle: number): number {
  const a = island.lobeAmp
  const p = island.lobePhase
  return (
    1 +
    a.x * Math.sin(ORDERS.x * angle + p.x) +
    a.y * Math.sin(ORDERS.y * angle + p.y) +
    a.z * Math.sin(ORDERS.z * angle + p.z) +
    a.w * Math.sin(ORDERS.w * angle + p.w)
  )
}

/** Largest possible shore factor, for cheap bounding-circle early-outs. */
export function maxFactor(island: IslandSpec): number {
  const a = island.lobeAmp
  return 1 + Math.abs(a.x) + Math.abs(a.y) + Math.abs(a.z) + Math.abs(a.w)
}

/** Smallest possible shore factor. */
export function minFactor(island: IslandSpec): number {
  const a = island.lobeAmp
  return 1 - Math.abs(a.x) - Math.abs(a.y) - Math.abs(a.z) - Math.abs(a.w)
}

/**
 * Distance from the island centre divided by the shore factor along that bearing: the circular
 * radii (`rock_ratio * radius`, `radius + shoal_margin`) compare against this directly.
 */
export function normalizedDistance(island: IslandSpec, x: number, z: number): number {
  const dx = x - island.pos.x
  const dz = z - island.pos.z
  const dist = Math.sqrt(dx * dx + dz * dz)
  if (dist < 0.0001) return 0
  return dist / factor(island, Math.atan2(dz, dx))
}

/** Outer radius past which the island cannot touch anything (apron included). */
export function reachRadius(island: IslandSpec): number {
  return (island.radius + island.shoalMargin) * maxFactor(island)
}

/** Angular resolution of the rock wall. */
export function wallSegments(island: IslandSpec): number {
  return clampInt(Math.round(island.radius * 1.2), 20, 56)
}

/** Bearing of wall vertex `i` (radians, `atan2(dz, dx)` convention). */
export function wallAngle(island: IslandSpec, index: number): number {
  return (Math.PI * 2 * index) / wallSegments(island)
}

/** Local XZ offset of the coastline contour `ratio * radius * F(a)` at wall vertex `i`. */
export function contourPoint(island: IslandSpec, index: number, ratio: number): Vec2 {
  const angle = wallAngle(island, index)
  const r = island.radius * ratio * factor(island, angle)
  return vec2(Math.cos(angle) * r, Math.sin(angle) * r)
}

/**
 * Deterministic coastline: harmonic amplitudes from the island kind's range, split unevenly
 * across the four orders, with phases drawn from the island's own seed.
 */
export function assignShape(island: IslandSpec): void {
  const rng = new LabRng(0x5ea1 + island.shapeSeed * 7919)
  const ampRange = KIND_AMP_RANGE[island.kind] ?? DEFAULT_AMP_RANGE
  const total = Math.min(rng.rangeFloat(ampRange.x, ampRange.y), MAX_AMP_SUM)
  const w = vec4(
    rng.rangeFloat(0.8, 1.6),
    rng.rangeFloat(0.5, 1.2),
    rng.rangeFloat(0.2, 0.7),
    rng.rangeFloat(0.1, 0.5),
  )
  const wSum = w.x + w.y + w.z + w.w
  island.lobeAmp = scaleVec4(w, total / wSum)
  island.lobePhase = vec4(
    rng.rangeFloat(0, Math.PI * 2),
    rng.rangeFloat(0, Math.PI * 2),
    rng.rangeFloat(0, Math.PI * 2),
    rng.rangeFloat(0, Math.PI * 2),
  )
}
