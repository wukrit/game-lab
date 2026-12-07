import { normalizedDistance, reachRadius } from './island-shape.ts'
import { clamp, smoothstep } from './math.ts'
import type { IslandSpec, ScenarioSpec } from './types.ts'

/**
 * Charted seabed: open-ocean depth, the sloping turquoise beach apron around every sea stack,
 * and the sandbar / reef crests declared by the scenario's `ShoalSpec` list.
 *
 * Depth is a pure function of the horizontal position and the scenario, so the grounding tier
 * and the pure tests agree exactly on where the keel touches bottom.
 */

/** Open-ocean water depth in metres. */
export const DEEP_DEPTH = 24
/** Default turquoise beach apron width from each island's radius out to open water. */
export const ISLAND_SHOAL_MARGIN = 22
/** Solid rock core radius as a fraction of the island radius; the seabed is dry inside it. */
export const ISLAND_ROCK_RATIO = 0.8
/** Shallow water below this depth counts as sheltered from the open swell. */
export const SHELTER_DEPTH = 6
export const SHELTER_MIN = 0.35

/** Water depth in metres at a world position: 0.0 on the rock shore, `DEEP_DEPTH` offshore. */
export function depthAt(x: number, z: number, spec: ScenarioSpec): number {
  let depth = DEEP_DEPTH
  for (const island of spec.islands) {
    if (!withinReach(island, x, z)) continue
    // Distance is measured along the bent coastline (divided by the shore factor), so the
    // apron follows every lobe and bay of the rock wall.
    const dist = normalizedDistance(island, x, z)
    const shoreR = island.radius * ISLAND_ROCK_RATIO
    const shoalEnd = island.radius + island.shoalMargin
    const t = smoothstep(shoreR, shoalEnd, dist)
    depth = Math.min(depth, DEEP_DEPTH * t)
  }
  for (const shoal of spec.shoals) {
    const dx = x - shoal.pos.x
    const dz = z - shoal.pos.z
    const shoalDist = Math.sqrt(dx * dx + dz * dz)
    const crestR = Math.max(shoal.radius, 0)
    const outerR = Math.max(shoal.outerRadius, crestR + 1)
    const shoalT = smoothstep(crestR, outerR, shoalDist)
    depth = Math.min(depth, shoal.crestDepth + (DEEP_DEPTH - shoal.crestDepth) * shoalT)
  }
  return Math.max(depth, 0)
}

/** True where the bottom is hard rock: inside an island's shoreline, or on a reef shoal. */
export function isReefAt(x: number, z: number, spec: ScenarioSpec): boolean {
  for (const island of spec.islands) {
    if (!withinReach(island, x, z)) continue
    if (normalizedDistance(island, x, z) <= island.radius * 1.05) return true
  }
  for (const shoal of spec.shoals) {
    if (!shoal.isReef) continue
    const dx = x - shoal.pos.x
    const dz = z - shoal.pos.z
    if (Math.sqrt(dx * dx + dz * dz) <= shoal.outerRadius) return true
  }
  return false
}

/** Swell shelter factor: 0.35 in the thinnest shoal water, rising to 1.0 in open water. */
export function waveShelterAt(x: number, z: number, spec: ScenarioSpec): number {
  const depth = depthAt(x, z, spec)
  return clamp(smoothstep(0, SHELTER_DEPTH, depth), SHELTER_MIN, 1)
}

/** Cheap bounding-circle test: false when the point is beyond any reach of the island apron. */
function withinReach(island: IslandSpec, x: number, z: number): boolean {
  const dx = x - island.pos.x
  const dz = z - island.pos.z
  const reach = reachRadius(island)
  return dx * dx + dz * dz <= reach * reach
}
