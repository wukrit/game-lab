import { vec3 } from './math.ts'
import type { ScenarioSpec, Vec3 } from './types.ts'

/**
 * Tidal current field: a uniform background drift plus the classic 2D potential-flow doublet
 * around every island (flow past a circular cylinder).
 *
 * The doublet perturbation is analytically divergence-free, so it adds zero normal flow at the
 * island's blocking radius, accelerates smoothly around the flanks, and leaves open water at
 * exactly the background drift. With `currentSpeedMs === 0` the field returns exact zero.
 */

/** Below this background speed the water is treated as slack: exact zero, no per-tick cost. */
export const MIN_CURRENT_SPEED = 0.0001
/** Island blocking radius as a fraction of its spec radius (rock core plus hull margin). */
export const ISLAND_BLOCK_RATIO = 0.85
/** Floor on r^2 as a multiple of the blocking radius squared, so the doublet never goes singular. */
export const CORE_MARGIN = 1.05
/** Peak horizontal current as a multiple of the background drift (the doublet's exact maximum). */
export const CLAMP_RATIO = 2

/** Compass bearing (0 = -Z North, 90 = +X East) converted to the direction water flows toward. */
export function currentToDir(deg: number): Vec3 {
  const radians = (deg * Math.PI) / 180
  return vec3(Math.sin(radians), 0, -Math.cos(radians))
}

/** Horizontal water velocity (m/s) at a world position. */
export function velocityAt(x: number, z: number, spec: ScenarioSpec): Vec3 {
  const speed = spec.currentSpeedMs
  if (speed <= MIN_CURRENT_SPEED) return vec3()
  const flow = currentToDir(spec.currentToDeg)
  const fx = flow.x
  const fz = flow.z
  let vx = fx * speed
  let vz = fz * speed
  for (const island of spec.islands) {
    const a = island.radius * ISLAND_BLOCK_RATIO
    if (a <= 0) continue
    const dx = x - island.pos.x
    const dz = z - island.pos.z
    // Flow frame: s runs downstream, n runs across the stream.
    const s = dx * fx + dz * fz
    const n = -dx * fz + dz * fx
    const r2 = Math.max(s * s + n * n, a * a * CORE_MARGIN)
    const a2OverR4 = (a * a) / (r2 * r2)
    const duS = -speed * a2OverR4 * (s * s - n * n)
    const duN = -speed * a2OverR4 * (2 * s * n)
    // Back to world axes: downstream = (fx, fz), across-stream = (-fz, fx).
    vx += fx * duS - fz * duN
    vz += fz * duS + fx * duN
  }
  const limit = speed * CLAMP_RATIO
  const flatLength = Math.sqrt(vx * vx + vz * vz)
  if (flatLength > limit) {
    vx = (vx / flatLength) * limit
    vz = (vz / flatLength) * limit
  }
  return vec3(vx, 0, vz)
}
