// Port of games/helm-lab/island_builder.gd: one faceted, vertex-coloured island mesh.
//
// The terrain is a polar height field over the island's bent coastline (`sim/island-shape.ts`):
// ring `u` sits at `u * radius * F(a)` along bearing `a`, so the `u = 0.80` cliff-foot ring lands
// exactly on the Jolt rock-wall polygon (same bearings, same radii) and the `u = 1.05` sand lip
// sits on the hard-reef line the seabed uses. Every island kind (`isle`, `cay`, `crag`, `stack`)
// keeps its own rings, beach/shelf curves and fluted-cliff profile.
//
// The palms, bushes, boulders, snags, tufts, driftwood and outcrops authored in
// `island_props.glb` are baked into the same vertex buffer, so an island is ONE draw call and ONE
// shadow draw call. The writer emits non-indexed triangles, a flat face normal per triangle and a
// linear vertex colour. Colours are authored in sRGB exactly like the Godot palette and converted
// once per vertex with the piecewise sRGB transfer curve, so Three.js receives linear albedo.
//
// READ-ONLY CACHE CONTRACT
// ---------------------------------------------------------------------------------------------
// `buildMesh()` returns a permanent, cross-reset cache entry keyed by the island spec and its
// levelled pads. Callers MUST NOT dispose a cache-owned island geometry in a per-reset
// `ResourceScope`, and must not mutate its attributes. `disposeIslandMeshCache()` is the only
// owner-side release, intended for a full page/app teardown (or hot reload) and never for an
// in-game reset -- exactly like `forma-assets.ts`'s static caches.
//
// `getIslandPropParts()` must have finished loading (`await preloadCommonFormaAssets()`) before
// the first `buildMesh()`; the getter throws a descriptive error otherwise.

import {
  BufferGeometry,
  Color,
  Euler,
  Float32BufferAttribute,
  Matrix3,
  Matrix4,
  Quaternion,
  Vector3,
} from 'three/webgpu'
import type { FormaPart } from '../assets/forma-assets.ts'
import { getIslandPropParts } from '../assets/forma-assets.ts'
import { factor, LabRng, wallAngle, wallSegments } from '../sim/island-shape.ts'
import { clamp, lerp, smoothstep, TAU } from '../sim/math.ts'
import type { IslandSpec, Vec2 } from '../sim/types.ts'

/** The ring that coincides with the Jolt rock wall. */
export const CLIFF_U = 0.8
/** Stacks and crags rise as fluted cliffs between the wall ring and their flute-top ring. */
export const STACK_TOP_U = 0.43
export const CRAG_TOP_U = 0.56
/** Outer rings shared by every kind: underwater toe, waterline lip, shore shelf, cliff foot. */
export const OUTER_RINGS: readonly number[] = [1.3, 1.16, 1.05, 0.96, 0.88, 0.8]
export const BEACH_HEIGHTS: readonly number[] = [-3, -1.4, -0.3, 0.35, 0.8, 1.2]
export const SHELF_HEIGHTS: readonly number[] = [-3, -1.6, -0.4, 0.2, 0.6, 1.4]

const FLUTE_DEPTH: Record<string, number> = { stack: 0.08, crag: 0.05 }

const INNER_RINGS: Record<string, readonly number[]> = {
  stack: [0.78, 0.73, 0.67, 0.61, 0.55, 0.49, 0.43, 0.32, 0.18],
  crag: [0.76, 0.7, 0.63, 0.56, 0.48, 0.4, 0.32, 0.24, 0.16, 0.08],
  isle: [0.76, 0.7, 0.62, 0.54, 0.46, 0.38, 0.3, 0.22, 0.14, 0.07],
  cay: [0.66, 0.5, 0.34, 0.18],
}

/** Fort curtain-wall pad radius, metres (the view applies it to every `fort` landmark). */
export const FORT_PAD_RADIUS = 11
/** Lighthouse / wreck / other landmark pad radius, metres. */
export const DEFAULT_PAD_RADIUS = 5

/** Landmark pad radius shared by every scene builder. */
export function landmarkPadRadius(kind: string): number {
  return kind === 'fort' ? FORT_PAD_RADIUS : DEFAULT_PAD_RADIUS
}

// Baked palette for the cel-lit terrain, authored in sRGB and converted to linear by the writer.
const SAND = new Color(0.85, 0.71, 0.47)
const WET_SAND = new Color(0.56, 0.45, 0.29)
const GRASS = new Color(0.29, 0.52, 0.2)
const DRY_GRASS = new Color(0.58, 0.6, 0.28)
const FOLIAGE = new Color(0.17, 0.4, 0.18)

/** Prop material -> terrain vertex colour. Forma stores the part's material name. */
const PROP_COLORS: Record<string, Color> = {
  trunk: new Color(0.46, 0.33, 0.2),
  frond: new Color(0.24, 0.52, 0.21),
  foliage: new Color(0.17, 0.4, 0.18),
  rock: new Color(0.41, 0.4, 0.365),
  driftwood: new Color(0.52, 0.46, 0.38),
  tuft: new Color(0.62, 0.6, 0.3),
}

/** One levelled landmark pad: island-local centre, radius and pad height. */
export interface IslandPlateau {
  readonly x: number
  readonly z: number
  readonly radius: number
  readonly height: number
}

/** Static, cross-reset cache of committed island meshes (see the header contract). */
const islandMeshCache = new Map<string, BufferGeometry>()

/** Builds one island's immutable mesh; repeated calls return the same cached geometry. */
export class IslandBuilder {
  readonly island: IslandSpec

  private readonly noise: FastNoise
  private readonly ridge: FastNoise
  private readonly plateaus: IslandPlateau[] = []
  private readonly baseColor: Color
  private propParts: readonly FormaPart[] = []

  constructor(island: IslandSpec) {
    this.island = island
    this.baseColor = new Color(island.color.r, island.color.g, island.color.b)
    this.noise = new FastNoise({
      seed: island.shapeSeed * 131 + 7,
      frequency: 1 / Math.max(8, island.radius * 0.55),
      fractal: 'fbm',
      octaves: 2,
    })
    this.ridge = new FastNoise({
      seed: island.shapeSeed * 173 + 3,
      frequency: 1 / Math.max(6, island.radius * 0.35),
      fractal: 'ridged',
      octaves: 3,
    })
  }

  /**
   * Levels a pad of `radius` metres around an island-local point at its natural height, so a
   * landmark sits flat. Call before `buildMesh()`; returns the pad height.
   */
  addPlateau(local: Vec2, radius: number): number {
    const height = this.heightAtLocal(local)
    this.plateaus.push({ x: local.x, z: local.y, radius, height })
    return height
  }

  /**
   * The island mesh in island-local space (origin at the island centre, y = sea level). Cached by
   * spec + pads: repeated resets, ship swaps and benchmark segment resets return the same
   * immutable geometry instead of rebuilding the terrain and scattering the props again.
   */
  buildMesh(): BufferGeometry {
    const key = meshKey(this.island, this.plateaus)
    const cached = islandMeshCache.get(key)
    if (cached !== undefined) return cached

    const writer = new FacetedWriter()
    const rng = new LabRng(0xb1a5 + this.island.shapeSeed * 104729)
    // Fail fast (with forma-assets' descriptive error) before the terrain walk if the props were
    // never preloaded; the parts themselves are a permanent cache entry.
    this.propParts = getIslandPropParts()
    this.buildTerrain(writer)
    this.scatterProps(writer, rng)
    const mesh = writer.commit()
    islandMeshCache.set(key, mesh)
    return mesh
  }

  /** Terrain height (metres above sea level) at an island-local XZ offset. */
  heightAtLocal(local: Vec2): number {
    const dist = Math.hypot(local.x, local.y)
    if (dist < 0.0001) return this.height(0, 0, 0, 0)
    const angle = Math.atan2(local.y, local.x)
    const u = dist / (this.island.radius * factor(this.island, angle))
    return this.height(u, angle, local.x, local.y)
  }

  // --- Terrain --------------------------------------------------------------------------------

  private rings(): number[] {
    const inner = INNER_RINGS[this.island.kind] ?? INNER_RINGS.stack ?? []
    return [...OUTER_RINGS, ...inner]
  }

  private buildTerrain(writer: FacetedWriter): void {
    const segments = wallSegments(this.island)
    const rings = this.rings()
    const grid: Vector3[][] = []

    for (let r = 0; r < rings.length; r++) {
      const u = rings[r] ?? 0
      const row: Vector3[] = []
      for (let s = 0; s < segments; s++) {
        let angle = wallAngle(this.island, s)
        let flute = 1
        if (u < CLIFF_U - 0.001) {
          if (this.isCliffy() && u >= this.fluteTop()) {
            // Fluted cliff: one nudge per column, fading in above the exact wall foot.
            const rise = (CLIFF_U - u) / (CLIFF_U - this.fluteTop())
            const depth = FLUTE_DEPTH[this.island.kind] ?? 0.05
            const nudge = (this.hash01(s * 131 + 17) - 0.5) * 2 * depth
            flute += nudge * Math.min(1, rise * 3)
          } else {
            // Interior rings wobble around their bearing so facets do not read as spokes; the
            // outer rings, cliff foot included, stay on the wall bearings.
            angle += (this.hash01(r * 977 + s * 131) - 0.5) * (TAU / segments) * 0.55
          }
        }
        const radius = u * flute * this.island.radius * factor(this.island, angle)
        const localX = Math.cos(angle) * radius
        const localZ = Math.sin(angle) * radius
        row.push(new Vector3(localX, this.height(u, angle, localX, localZ), localZ))
      }
      grid.push(row)
    }

    for (let r = 0; r < rings.length - 1; r++) {
      const outer = grid[r]
      const inner = grid[r + 1]
      if (outer === undefined || inner === undefined) continue
      for (let s = 0; s < segments; s++) {
        const s1 = (s + 1) % segments
        const a = outer[s]
        const b = outer[s1]
        const c = inner[s]
        const d = inner[s1]
        if (a === undefined || b === undefined || c === undefined || d === undefined) continue
        const uOuter = rings[r] ?? 0
        const uInner = rings[r + 1] ?? 0
        if ((r + s) % 2 === 0) {
          this.terrainTri(writer, a, b, d, uOuter, uInner)
          this.terrainTri(writer, a, d, c, uOuter, uInner)
        } else {
          this.terrainTri(writer, a, b, c, uOuter, uInner)
          this.terrainTri(writer, b, d, c, uOuter, uInner)
        }
      }
    }

    const last = rings.length - 1
    const lastRow = grid[last]
    if (lastRow === undefined) return
    const centre = new Vector3(0, this.height(0, 0, 0, 0), 0)
    for (let s = 0; s < segments; s++) {
      const s1 = (s + 1) % segments
      const a = lastRow[s]
      const b = lastRow[s1]
      if (a === undefined || b === undefined) continue
      this.terrainTri(writer, a, b, centre, rings[last] ?? 0, 0)
    }
  }

  private terrainTri(
    writer: FacetedWriter,
    a: Vector3,
    b: Vector3,
    c: Vector3,
    uOuter: number,
    uInner: number,
  ): void {
    const normal = faceNormal(a, b, c)
    let second = b
    let third = c
    if (normal.y < 0) {
      second = c
      third = b
      normal.negate()
    }
    const centroidX = (a.x + b.x + c.x) / 3
    const centroidY = (a.y + b.y + c.y) / 3
    const centroidZ = (a.z + b.z + c.z) / 3
    const colour = this.terrainColor(
      centroidX,
      centroidY,
      centroidZ,
      normal,
      (uOuter + uInner) * 0.5,
    )
    writer.triOriented(a, second, third, normal, colour)
  }

  private terrainColor(x: number, y: number, z: number, normal: Vector3, u: number): Color {
    const jitter = this.hash01(Math.trunc(x * 13) * 7919 + Math.trunc(z * 17)) - 0.5
    const beachy = this.island.kind === 'isle' || this.island.kind === 'cay'
    const rock = lighten(this.baseColor, 0.05 + jitter * 0.1)
    let colour: Color
    if (u >= CLIFF_U - 0.001) {
      if (beachy) colour = y < 0.25 ? WET_SAND : SAND
      else colour = y < 0.3 ? darken(this.baseColor, 0.3) : darken(rock, 0.08)
    } else if (normal.y < 0.62) {
      colour = rock
    } else {
      colour = this.landColor(x, y, z, normal, rock)
    }
    return jitter > 0 ? lighten(colour, jitter * 0.08) : darken(colour, -jitter * 0.1)
  }

  private landColor(x: number, y: number, z: number, normal: Vector3, rock: Color): Color {
    const n = this.noise.getNoise2d(x * 1.7, z * 1.7)
    switch (this.island.kind) {
      case 'cay':
        return y > 1.7 && n > -0.1 ? mixColor(GRASS, DRY_GRASS, 0.5) : SAND
      case 'crag':
        if (y > this.island.height * 0.8) return lighten(rock, 0.08)
        return normal.y > 0.82 && n > 0.15 ? darken(GRASS, 0.15) : rock
      case 'stack':
        return y > this.island.height * 0.6 ? darken(GRASS, 0.05) : rock
      default:
        if (y < 2.4) return DRY_GRASS
        return mixColor(GRASS, DRY_GRASS, clamp(0.25 - n, 0, 0.6))
    }
  }

  /**
   * Analytic terrain height at normalized ring radius `u` along bearing `angle`. Continuous across
   * the cliff foot, so the mesh, the props and the landmarks all sit on one surface.
   */
  private height(u: number, _angle: number, x: number, z: number): number {
    let h = this.naturalHeight(u, x, z)
    for (const pad of this.plateaus) {
      const d = Math.hypot(x - pad.x, z - pad.z)
      h = lerp(pad.height, h, smoothstep(pad.radius, pad.radius * 1.7, d))
    }
    return h
  }

  private naturalHeight(u: number, x: number, z: number): number {
    if (u >= CLIFF_U) {
      const beachy = this.island.kind === 'isle' || this.island.kind === 'cay'
      return this.outerHeight(u, beachy)
    }
    const h = this.island.height
    const n1 = this.noise.getNoise2d(x, z)
    switch (this.island.kind) {
      case 'stack': {
        // Tapering sea pillar: a steep fluted wall up to 86% of the height, then a grassy cap.
        if (u >= STACK_TOP_U) {
          const t = clamp((CLIFF_U - u) / (CLIFF_U - STACK_TOP_U), 0, 1)
          const ledge = 0.05 * h * Math.sin(t * Math.PI) * n1
          return 1.4 + (0.86 * h - 1.4) * t ** 0.7 + ledge
        }
        const dome = 1 - (u / STACK_TOP_U) ** 2
        return 0.86 * h + 0.14 * h * dome + n1 * 0.05 * h * dome
      }
      case 'crag': {
        // Sea cliff at the shore, then a broad ridged massif with a flat-shouldered summit.
        const ridge = clamp(this.ridge.getNoise2d(x, z) * 0.5 + 0.5, 0, 1)
        const cliff = 0.25 * h * smoothstep(CLIFF_U, 0.68, u)
        const massif = (h - 1.4 - 0.25 * h) * (1 - (u / CLIFF_U) ** 1.7)
        return 1.4 + cliff + massif * (0.55 + 0.6 * ridge)
      }
      case 'cay': {
        const crown = 1 - (u / CLIFF_U) ** 2
        return 1.2 + (h - 1.2) * crown * (0.8 + 0.3 * n1)
      }
      default: {
        if (u >= 0.72) return lerp(1.2, 3.2, smoothstep(CLIFF_U, 0.72, u))
        const hill = (1 - u / 0.72) ** 1.1
        const n2 = this.ridge.getNoise2d(x * 0.6, z * 0.6)
        return Math.max(2.8, 3.2 + (h - 3.2) * hill * (0.62 + 0.45 * n1) + n2 * 1.2)
      }
    }
  }

  private outerHeight(u: number, beachy: boolean): number {
    const heights = beachy ? BEACH_HEIGHTS : SHELF_HEIGHTS
    const outer0 = OUTER_RINGS[0] ?? 1.3
    if (u >= outer0) return heights[0] ?? 0
    for (let i = 0; i < OUTER_RINGS.length - 1; i++) {
      const u0 = OUTER_RINGS[i]
      const u1 = OUTER_RINGS[i + 1]
      const h0 = heights[i]
      const h1 = heights[i + 1]
      if (u0 === undefined || u1 === undefined || h0 === undefined || h1 === undefined) continue
      if (u <= u0 && u >= u1) return lerp(h0, h1, (u0 - u) / (u0 - u1))
    }
    return heights[heights.length - 1] ?? 0
  }

  private fluteTop(): number {
    return this.island.kind === 'stack' ? STACK_TOP_U : CRAG_TOP_U
  }

  private isCliffy(): boolean {
    return this.island.kind === 'stack' || this.island.kind === 'crag'
  }

  private hash01(n: number): number {
    // GDScript ints are 64-bit; JS bitwise ops are 32-bit, so this runs the same 0x27D4EB2D
    // mixing recipe modulo 2^32. It only needs to be stable per island seed.
    let h = (Math.imul(n, 0x27d4eb2d) + Math.imul(this.island.shapeSeed, 0x165667b1)) | 0
    h ^= h >>> 15
    h = Math.imul(h, 0x2c1b3c6d) | 0
    h ^= h >>> 12
    return ((h >>> 0) % 65536) / 65535
  }

  // --- Props ----------------------------------------------------------------------------------

  private scatterProps(writer: FacetedWriter, rng: LabRng): void {
    const r = this.island.radius
    switch (this.island.kind) {
      case 'isle':
        this.scatter(writer, rng, Math.floor(r * 0.22), 0.4, 0.86, 0.5, 'palm')
        this.scatter(writer, rng, Math.floor(r * 0.18), 0.05, 0.7, 0.55, 'bush')
        this.scatter(writer, rng, 3, 0.84, 1.0, 1.0, 'boulder')
        this.scatter(writer, rng, 1, 0.72, 0.98, 1.0, 'driftwood')
        break
      case 'cay':
        this.scatter(writer, rng, Math.floor(r * 0.14) + 1, 0.1, 0.82, 0.6, 'palm')
        this.scatter(writer, rng, 2, 0.05, 0.6, 0.6, 'tuft')
        this.scatter(writer, rng, 1, 0.2, 0.62, 0.65, 'bush')
        this.scatter(writer, rng, 1, 0.7, 0.98, 1.0, 'driftwood')
        this.scatter(writer, rng, 1, 0.86, 1.0, 1.0, 'boulder')
        break
      case 'crag':
        this.scatter(writer, rng, 3, 0.1, 0.7, 0.3, 'bush')
        this.scatter(writer, rng, 8, 0.8, 1.04, 1.0, 'boulder')
        this.scatter(writer, rng, 2, 0.3, 0.75, 1.0, 'snag')
        this.scatter(writer, rng, 1, 0.46, 0.9, 0.8, 'outcrop')
        break
      default:
        this.scatter(writer, rng, 1, 0.05, 0.5, 0.4, 'palm')
        this.scatter(writer, rng, 1, 0.05, 0.6, 0.4, 'bush')
        this.scatter(writer, rng, 3, 0.8, 1.02, 1.0, 'boulder')
        this.scatter(writer, rng, 1, 0.42, 0.84, 0.8, 'outcrop')
        this.scatter(writer, rng, 2, 0.12, 0.62, 0.6, 'tuft')
        break
    }
  }

  /**
   * Places `count` props of `kind` at random bearings with normalized radius in [uMin, uMax],
   * rejecting slopes steeper than `maxSlope` (rise over run). Deterministic per island seed.
   */
  private scatter(
    writer: FacetedWriter,
    rng: LabRng,
    count: number,
    uMin: number,
    uMax: number,
    maxSlope: number,
    kind: PropGroup,
  ): void {
    let placed = 0
    let attempts = 0
    while (placed < count && attempts < count * 12) {
      attempts += 1
      const angle = rng.rangeFloat(0, TAU)
      const u = rng.rangeFloat(uMin, uMax)
      const radius = u * this.island.radius * factor(this.island, angle)
      const local: Vec2 = { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius }
      const h = this.heightAtLocal(local)
      if (this.slopeAt(local) > maxSlope) continue
      const base = new Vector3(local.x, h, local.y)
      if (kind === 'palm' && h < 0.6) continue
      if ((kind === 'bush' || kind === 'snag') && h < 0.9) continue
      if (kind === 'tuft' && h < 0.4) continue
      this.placeProp(writer, rng, base, kind)
      placed += 1
    }
  }

  /**
   * Appends every authored Forma part whose node name starts with `group_`, with a deterministic
   * per-placement yaw, tilt and uniform scale. The parts go into the island's existing vertex
   * colour surface, so dressing costs no extra draw call.
   */
  private placeProp(writer: FacetedWriter, rng: LabRng, base: Vector3, group: PropGroup): void {
    let scale = rng.rangeFloat(0.86, 1.16)
    const yaw = rng.rangeFloat(0, TAU)
    const tiltX = group === 'palm' ? rng.rangeFloat(-0.06, 0.06) : 0
    const tiltZ = group === 'palm' ? rng.rangeFloat(-0.06, 0.06) : 0
    if (group === 'boulder') {
      scale = rng.rangeFloat(0.95, 1.75) * clamp(this.island.radius / 22, 0.85, 1.45)
    } else if (group === 'outcrop') {
      scale = rng.rangeFloat(0.85, 1.55) * clamp(this.island.radius / 22, 0.85, 1.35)
    } else if (group === 'bush') {
      scale = rng.rangeFloat(1.05, 1.55)
    } else if (group === 'tuft') {
      scale = rng.rangeFloat(0.75, 1.25)
    } else if (group === 'driftwood') {
      scale = rng.rangeFloat(0.72, 1.05)
    }

    const quaternion = new Quaternion().setFromEuler(new Euler(tiltX, yaw, tiltZ, 'YXZ'))
    const matrix = new Matrix4().compose(base, quaternion, new Vector3(scale, scale, scale))
    let appended = 0
    for (const part of this.propParts) {
      if (!part.name.startsWith(`${group}_`)) continue
      let colour = PROP_COLORS[part.material] ?? this.baseColor
      if (group === 'boulder') colour = darken(this.baseColor, rng.rangeFloat(0, 0.22))
      writer.appendMesh(part.geometry, matrix, colour)
      appended += 1
    }

    // The authored asset always covers these groups; the 20-face blobs remain as a procedural
    // fallback so a trimmed asset pack still dresses an island instead of leaving it bare.
    if (appended > 0) return
    if (group === 'bush') this.blobBush(writer, rng, base)
    else if (group === 'boulder') this.blobBoulder(writer, rng, base)
  }

  private blobBush(writer: FacetedWriter, rng: LabRng, base: Vector3): void {
    const size = rng.rangeFloat(1.2, 2.3)
    const centre = new Vector3(base.x, base.y + size * 0.35, base.z)
    writer.blob(
      centre,
      new Vector3(size, size * 0.72, size),
      rng,
      darken(FOLIAGE, rng.rangeFloat(0, 0.2)),
      0.22,
    )
  }

  private blobBoulder(writer: FacetedWriter, rng: LabRng, base: Vector3): void {
    const size = rng.rangeFloat(0.9, 2.6) * clamp(this.island.radius / 20, 0.8, 1.6)
    const centre = new Vector3(base.x, base.y + size * 0.15, base.z)
    writer.blob(
      centre,
      new Vector3(
        size * rng.rangeFloat(0.8, 1.3),
        size * rng.rangeFloat(0.55, 0.9),
        size * rng.rangeFloat(0.8, 1.3),
      ),
      rng,
      darken(this.baseColor, rng.rangeFloat(0, 0.25)),
      0.28,
    )
  }

  private slopeAt(local: Vec2): number {
    const e = 0.8
    const dx =
      this.heightAtLocal({ x: local.x + e, y: local.y }) -
      this.heightAtLocal({ x: local.x - e, y: local.y })
    const dz =
      this.heightAtLocal({ x: local.x, y: local.y + e }) -
      this.heightAtLocal({ x: local.x, y: local.y - e })
    return Math.hypot(dx, dz) / (2 * e)
  }
}

type PropGroup = 'palm' | 'bush' | 'boulder' | 'snag' | 'tuft' | 'driftwood' | 'outcrop'

/** Full teardown only: frees every cached island geometry and clears the cache. */
export function disposeIslandMeshCache(): void {
  for (const geometry of islandMeshCache.values()) geometry.dispose()
  islandMeshCache.clear()
}

/**
 * Deterministic signature of everything that shapes an island mesh: the spec's geometry, seed and
 * palette plus the levelled pads. JSON's shortest round-trip doubles keep a spec differing in one
 * bit from aliasing another island's mesh.
 */
function meshKey(spec: IslandSpec, plateaus: readonly IslandPlateau[]): string {
  return JSON.stringify([
    spec.id,
    spec.kind,
    spec.pos.x,
    spec.pos.y,
    spec.pos.z,
    spec.radius,
    spec.height,
    spec.color.r,
    spec.color.g,
    spec.color.b,
    spec.color.a,
    spec.shapeSeed,
    spec.lobeAmp.x,
    spec.lobeAmp.y,
    spec.lobeAmp.z,
    spec.lobeAmp.w,
    spec.lobePhase.x,
    spec.lobePhase.y,
    spec.lobePhase.z,
    spec.lobePhase.w,
    plateaus.map((pad) => [pad.x, pad.z, pad.radius, pad.height]),
  ])
}

function faceNormal(a: Vector3, b: Vector3, c: Vector3): Vector3 {
  const abx = b.x - a.x
  const aby = b.y - a.y
  const abz = b.z - a.z
  const acx = c.x - a.x
  const acy = c.y - a.y
  const acz = c.z - a.z
  const nx = aby * acz - abz * acy
  const ny = abz * acx - abx * acz
  const nz = abx * acy - aby * acx
  const length = Math.hypot(nx, ny, nz)
  if (length < 1e-9) return new Vector3(0, 1, 0)
  return new Vector3(nx / length, ny / length, nz / length)
}

function lighten(color: Color, amount: number): Color {
  return new Color(
    color.r + (1 - color.r) * amount,
    color.g + (1 - color.g) * amount,
    color.b + (1 - color.b) * amount,
  )
}

function darken(color: Color, amount: number): Color {
  const scale = 1 - amount
  return new Color(color.r * scale, color.g * scale, color.b * scale)
}

function mixColor(a: Color, b: Color, t: number): Color {
  return new Color(a.r + (b.r - a.r) * t, a.g + (b.g - a.g) * t, a.b + (b.b - a.b) * t)
}

/** Exact sRGB transfer function per channel, matching the Godot writer and lab_color include. */
function srgbToLinear(value: number): number {
  const c = clamp(value, 0, 1)
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}

/**
 * Faceted non-indexed writer: every triangle gets its own vertices, one face normal and one linear
 * colour. Three.js front faces are counter-clockwise around the normal, which `triOriented` and
 * `triAway` enforce explicitly so call order never decides which side shows.
 */
class FacetedWriter {
  private readonly positions: number[] = []
  private readonly normals: number[] = []
  private readonly colours: number[] = []

  /** Emits (a, b, c) wound counter-clockwise around `normal`. */
  triOriented(a: Vector3, b: Vector3, c: Vector3, normal: Vector3, colour: Color): void {
    const nx = (b.y - a.y) * (c.z - a.z) - (b.z - a.z) * (c.y - a.y)
    const ny = (b.z - a.z) * (c.x - a.x) - (b.x - a.x) * (c.z - a.z)
    const nz = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)
    const flip = nx * normal.x + ny * normal.y + nz * normal.z < 0
    const second = flip ? c : b
    const third = flip ? b : c
    const lr = srgbToLinear(colour.r)
    const lg = srgbToLinear(colour.g)
    const lb = srgbToLinear(colour.b)
    this.pushVertex(a, normal, lr, lg, lb)
    this.pushVertex(second, normal, lr, lg, lb)
    this.pushVertex(third, normal, lr, lg, lb)
  }

  /** Emits a triangle facing away from `inside`. */
  triAway(a: Vector3, b: Vector3, c: Vector3, inside: Vector3, colour: Color): void {
    const normal = faceNormal(a, b, c)
    const cx = (a.x + b.x + c.x) / 3 - inside.x
    const cy = (a.y + b.y + c.y) / 3 - inside.y
    const cz = (a.z + b.z + c.z) / 3 - inside.z
    if (normal.x * cx + normal.y * cy + normal.z * cz < 0) {
      this.triOriented(a, c, b, normal.negate(), colour)
    } else {
      this.triOriented(a, b, c, normal, colour)
    }
  }

  /** Jittered low-poly icosahedron (20 facets), for the procedural bush/boulder fallback. */
  blob(centre: Vector3, scale: Vector3, rng: LabRng, colour: Color, jitter: number): void {
    const t = (1 + Math.sqrt(5)) / 2
    const raw: readonly [number, number, number][] = [
      [-1, t, 0],
      [1, t, 0],
      [-1, -t, 0],
      [1, -t, 0],
      [0, -1, t],
      [0, 1, t],
      [0, -1, -t],
      [0, 1, -t],
      [t, 0, -1],
      [t, 0, 1],
      [-t, 0, -1],
      [-t, 0, 1],
    ]
    const vertices: Vector3[] = []
    for (const v of raw) {
      const length = Math.hypot(v[0], v[1], v[2])
      const radius = rng.rangeFloat(1 - jitter, 1 + jitter) / length
      vertices.push(
        new Vector3(
          centre.x + v[0] * radius * scale.x,
          centre.y + v[1] * radius * scale.y,
          centre.z + v[2] * radius * scale.z,
        ),
      )
    }
    const faces: readonly [number, number, number][] = [
      [0, 11, 5],
      [0, 5, 1],
      [0, 1, 7],
      [0, 7, 10],
      [0, 10, 11],
      [1, 5, 9],
      [5, 11, 4],
      [11, 10, 2],
      [10, 7, 6],
      [7, 1, 8],
      [3, 9, 4],
      [3, 4, 2],
      [3, 2, 6],
      [3, 6, 8],
      [3, 8, 9],
      [4, 9, 5],
      [2, 4, 11],
      [6, 2, 10],
      [8, 6, 7],
      [9, 8, 1],
    ]
    for (let f = 0; f < faces.length; f++) {
      const face = faces[f]
      if (face === undefined) continue
      const a = vertices[face[0]]
      const b = vertices[face[1]]
      const c = vertices[face[2]]
      if (a === undefined || b === undefined || c === undefined) continue
      this.triAway(a, b, c, centre, f % 3 === 0 ? lighten(colour, 0.06) : colour)
    }
  }

  /** Appends a Forma mesh (non-indexed position + normal) with a baked vertex colour. */
  appendMesh(geometry: BufferGeometry, matrix: Matrix4, colour: Color): void {
    const position = geometry.getAttribute('position')
    if (position === undefined || position.count === 0) return
    const normal = geometry.getAttribute('normal')
    const index = geometry.getIndex()
    const normalMatrix = new Matrix3().getNormalMatrix(matrix)
    const point = new Vector3()
    const vertexNormal = new Vector3()
    const count = index === null ? position.count : index.count
    const lr = srgbToLinear(colour.r)
    const lg = srgbToLinear(colour.g)
    const lb = srgbToLinear(colour.b)

    for (let i = 0; i + 2 < count; i += 3) {
      for (let k = 0; k < 3; k++) {
        const v = index === null ? i + k : index.getX(i + k)
        point.set(position.getX(v), position.getY(v), position.getZ(v)).applyMatrix4(matrix)
        this.positions.push(point.x, point.y, point.z)
        if (normal === undefined) {
          vertexNormal.set(0, 1, 0)
        } else {
          vertexNormal
            .set(normal.getX(v), normal.getY(v), normal.getZ(v))
            .applyMatrix3(normalMatrix)
            .normalize()
        }
        this.normals.push(vertexNormal.x, vertexNormal.y, vertexNormal.z)
        this.colours.push(lr, lg, lb)
      }
    }
  }

  commit(): BufferGeometry {
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new Float32BufferAttribute(this.positions, 3))
    geometry.setAttribute('normal', new Float32BufferAttribute(this.normals, 3))
    geometry.setAttribute('color', new Float32BufferAttribute(this.colours, 3))
    geometry.computeBoundingBox()
    geometry.computeBoundingSphere()
    return geometry
  }

  private pushVertex(vertex: Vector3, normal: Vector3, r: number, g: number, b: number): void {
    this.positions.push(vertex.x, vertex.y, vertex.z)
    this.normals.push(normal.x, normal.y, normal.z)
    this.colours.push(r, g, b)
  }
}

// --- FastNoiseLite subset ----------------------------------------------------------------------
//
// Godot bakes the terrain with FastNoiseLite: OpenSimplex2S ("simplex smooth") for the hills and
// the same generator in ridged mode for crag massifs. This is a compact port of exactly the code
// paths used here (2D OpenSimplex2S, FBm, ridged; lacunarity 2, gain 0.5, weighted strength 0),
// so the island silhouettes keep the Godot reference's character and stay seed-deterministic.
// Algorithm and gradient table: FastNoiseLite by Jordan Peck (MIT).

interface FastNoiseOptions {
  seed: number
  frequency: number
  fractal: 'fbm' | 'ridged'
  octaves: number
}

const PRIME_X = 501125321
const PRIME_Y = 1136930381
const GRADIENTS_2D: readonly number[] = [
  0.130526192220052, 0.99144486137381, 0.38268343236509, 0.923879532511287, 0.608761429008721,
  0.793353340291235, 0.793353340291235, 0.608761429008721, 0.923879532511287, 0.38268343236509,
  0.99144486137381, 0.130526192220051, 0.99144486137381, -0.130526192220051, 0.923879532511287,
  -0.38268343236509, 0.793353340291235, -0.60876142900872, 0.608761429008721, -0.793353340291235,
  0.38268343236509, -0.923879532511287, 0.130526192220052, -0.99144486137381, -0.130526192220052,
  -0.99144486137381, -0.38268343236509, -0.923879532511287, -0.608761429008721, -0.793353340291235,
  -0.793353340291235, -0.608761429008721, -0.923879532511287, -0.38268343236509, -0.99144486137381,
  -0.130526192220052, -0.99144486137381, 0.130526192220051, -0.923879532511287, 0.38268343236509,
  -0.793353340291235, 0.608761429008721, -0.608761429008721, 0.793353340291235, -0.38268343236509,
  0.923879532511287, -0.130526192220052, 0.99144486137381, 0.130526192220052, 0.99144486137381,
  0.38268343236509, 0.923879532511287, 0.608761429008721, 0.793353340291235, 0.793353340291235,
  0.608761429008721, 0.923879532511287, 0.38268343236509, 0.99144486137381, 0.130526192220051,
  0.99144486137381, -0.130526192220051, 0.923879532511287, -0.38268343236509, 0.793353340291235,
  -0.60876142900872, 0.608761429008721, -0.793353340291235, 0.38268343236509, -0.923879532511287,
  0.130526192220052, -0.99144486137381, -0.130526192220052, -0.99144486137381, -0.38268343236509,
  -0.923879532511287, -0.608761429008721, -0.793353340291235, -0.793353340291235,
  -0.608761429008721, -0.923879532511287, -0.38268343236509, -0.99144486137381, -0.130526192220052,
  -0.99144486137381, 0.130526192220051, -0.923879532511287, 0.38268343236509, -0.793353340291235,
  0.608761429008721, -0.608761429008721, 0.793353340291235, -0.38268343236509, 0.923879532511287,
  -0.130526192220052, 0.99144486137381, 0.130526192220052, 0.99144486137381, 0.38268343236509,
  0.923879532511287, 0.608761429008721, 0.793353340291235, 0.793353340291235, 0.608761429008721,
  0.923879532511287, 0.38268343236509, 0.99144486137381, 0.130526192220051, 0.99144486137381,
  -0.130526192220051, 0.923879532511287, -0.38268343236509, 0.793353340291235, -0.60876142900872,
  0.608761429008721, -0.793353340291235, 0.38268343236509, -0.923879532511287, 0.130526192220052,
  -0.99144486137381, -0.130526192220052, -0.99144486137381, -0.38268343236509, -0.923879532511287,
  -0.608761429008721, -0.793353340291235, -0.793353340291235, -0.608761429008721,
  -0.923879532511287, -0.38268343236509, -0.99144486137381, -0.130526192220052, -0.99144486137381,
  0.130526192220051, -0.923879532511287, 0.38268343236509, -0.793353340291235, 0.608761429008721,
  -0.608761429008721, 0.793353340291235, -0.38268343236509, 0.923879532511287, -0.130526192220052,
  0.99144486137381, 0.130526192220052, 0.99144486137381, 0.38268343236509, 0.923879532511287,
  0.608761429008721, 0.793353340291235, 0.793353340291235, 0.608761429008721, 0.923879532511287,
  0.38268343236509, 0.99144486137381, 0.130526192220051, 0.99144486137381, -0.130526192220051,
  0.923879532511287, -0.38268343236509, 0.793353340291235, -0.60876142900872, 0.608761429008721,
  -0.793353340291235, 0.38268343236509, -0.923879532511287, 0.130526192220052, -0.99144486137381,
  -0.130526192220052, -0.99144486137381, -0.38268343236509, -0.923879532511287, -0.608761429008721,
  -0.793353340291235, -0.793353340291235, -0.608761429008721, -0.923879532511287, -0.38268343236509,
  -0.99144486137381, -0.130526192220052, -0.99144486137381, 0.130526192220051, -0.923879532511287,
  0.38268343236509, -0.793353340291235, 0.608761429008721, -0.608761429008721, 0.793353340291235,
  -0.38268343236509, 0.923879532511287, -0.130526192220052, 0.99144486137381, 0.130526192220052,
  0.99144486137381, 0.38268343236509, 0.923879532511287, 0.608761429008721, 0.793353340291235,
  0.793353340291235, 0.608761429008721, 0.923879532511287, 0.38268343236509, 0.99144486137381,
  0.130526192220051, 0.99144486137381, -0.130526192220051, 0.923879532511287, -0.38268343236509,
  0.793353340291235, -0.60876142900872, 0.608761429008721, -0.793353340291235, 0.38268343236509,
  -0.923879532511287, 0.130526192220052, -0.99144486137381, -0.130526192220052, -0.99144486137381,
  -0.38268343236509, -0.923879532511287, -0.608761429008721, -0.793353340291235, -0.793353340291235,
  -0.608761429008721, -0.923879532511287, -0.38268343236509, -0.99144486137381, -0.130526192220052,
  -0.99144486137381, 0.130526192220051, -0.923879532511287, 0.38268343236509, -0.793353340291235,
  0.608761429008721, -0.608761429008721, 0.793353340291235, -0.38268343236509, 0.923879532511287,
  -0.130526192220052, 0.99144486137381, 0.38268343236509, 0.923879532511287, 0.923879532511287,
  0.38268343236509, 0.923879532511287, -0.38268343236509, 0.38268343236509, -0.923879532511287,
  -0.38268343236509, -0.923879532511287, -0.923879532511287, -0.38268343236509, -0.923879532511287,
  0.38268343236509, -0.38268343236509, 0.923879532511287,
]

class FastNoise {
  private readonly seed: number
  private readonly frequency: number
  private readonly fractal: 'fbm' | 'ridged'
  private readonly octaves: number
  private readonly fractalBounding: number

  constructor(options: FastNoiseOptions) {
    this.seed = options.seed
    this.frequency = options.frequency
    this.fractal = options.fractal
    this.octaves = options.octaves
    let amplitude = 0.5
    let total = 1
    for (let i = 1; i < options.octaves; i++) {
      total += amplitude
      amplitude *= 0.5
    }
    this.fractalBounding = 1 / total
  }

  getNoise2d(x: number, y: number): number {
    // FastNoiseLite applies the 2D simplex skew once, before the fractal octave chain.
    let px = x * this.frequency
    let py = y * this.frequency
    const skew = (px + py) * ((Math.sqrt(3) - 1) * 0.5)
    px += skew
    py += skew

    let sum = 0
    let amplitude = this.fractalBounding
    let seed = this.seed
    for (let i = 0; i < this.octaves; i++) {
      const noise = this.singleOpenSimplex2S(seed, px, py)
      seed += 1
      if (this.fractal === 'ridged') {
        const ridge = Math.abs(noise)
        sum += (ridge * -2 + 1) * amplitude
      } else {
        sum += noise * amplitude
      }
      amplitude *= 0.5
      px *= 2
      py *= 2
    }
    return sum
  }

  private singleOpenSimplex2S(seed: number, x: number, y: number): number {
    const g2 = (3 - Math.sqrt(3)) / 6
    let i = Math.floor(x)
    let j = Math.floor(y)
    const xi = x - i
    const yi = y - j

    i = Math.imul(i, PRIME_X)
    j = Math.imul(j, PRIME_Y)
    const i1 = i + PRIME_X
    const j1 = j + PRIME_Y

    const t = (xi + yi) * g2
    const x0 = xi - t
    const y0 = yi - t

    const a0 = 2 / 3 - x0 * x0 - y0 * y0
    let value = a0 * a0 * (a0 * a0) * this.gradCoord2(seed, i, j, x0, y0)
    const a1 = 2 * (1 - 2 * g2) * (1 / g2 - 2) * t + (-2 * (1 - 2 * g2) * (1 - 2 * g2) + a0)
    const x1 = x0 - (1 - 2 * g2)
    const y1 = y0 - (1 - 2 * g2)
    value += a1 * a1 * (a1 * a1) * this.gradCoord2(seed, i1, j1, x1, y1)

    const xmyi = xi - yi
    if (t > g2) {
      if (xi + xmyi > 1) {
        const x2 = x0 + (3 * g2 - 2)
        const y2 = y0 + (3 * g2 - 1)
        const a2 = 2 / 3 - x2 * x2 - y2 * y2
        if (a2 > 0) {
          value +=
            a2 * a2 * (a2 * a2) * this.gradCoord2(seed, i + (PRIME_X << 1), j + PRIME_Y, x2, y2)
        }
      } else {
        const x2 = x0 + g2
        const y2 = y0 + (g2 - 1)
        const a2 = 2 / 3 - x2 * x2 - y2 * y2
        if (a2 > 0) {
          value += a2 * a2 * (a2 * a2) * this.gradCoord2(seed, i, j + PRIME_Y, x2, y2)
        }
      }

      if (yi - xmyi > 1) {
        const x3 = x0 + (3 * g2 - 1)
        const y3 = y0 + (3 * g2 - 2)
        const a3 = 2 / 3 - x3 * x3 - y3 * y3
        if (a3 > 0) {
          value +=
            a3 * a3 * (a3 * a3) * this.gradCoord2(seed, i + PRIME_X, j + (PRIME_Y << 1), x3, y3)
        }
      } else {
        const x3 = x0 + (g2 - 1)
        const y3 = y0 + g2
        const a3 = 2 / 3 - x3 * x3 - y3 * y3
        if (a3 > 0) {
          value += a3 * a3 * (a3 * a3) * this.gradCoord2(seed, i + PRIME_X, j, x3, y3)
        }
      }
    } else {
      if (xi + xmyi < 0) {
        const x2 = x0 + (1 - g2)
        const y2 = y0 - g2
        const a2 = 2 / 3 - x2 * x2 - y2 * y2
        if (a2 > 0) {
          value += a2 * a2 * (a2 * a2) * this.gradCoord2(seed, i - PRIME_X, j, x2, y2)
        }
      } else {
        const x2 = x0 + (g2 - 1)
        const y2 = y0 + g2
        const a2 = 2 / 3 - x2 * x2 - y2 * y2
        if (a2 > 0) {
          value += a2 * a2 * (a2 * a2) * this.gradCoord2(seed, i + PRIME_X, j, x2, y2)
        }
      }

      if (yi < xmyi) {
        const x2 = x0 - g2
        const y2 = y0 - (g2 - 1)
        const a2 = 2 / 3 - x2 * x2 - y2 * y2
        if (a2 > 0) {
          value += a2 * a2 * (a2 * a2) * this.gradCoord2(seed, i, j - PRIME_Y, x2, y2)
        }
      } else {
        const x2 = x0 + g2
        const y2 = y0 + (g2 - 1)
        const a2 = 2 / 3 - x2 * x2 - y2 * y2
        if (a2 > 0) {
          value += a2 * a2 * (a2 * a2) * this.gradCoord2(seed, i, j + PRIME_Y, x2, y2)
        }
      }
    }

    return value * 18.24196194486065
  }

  private gradCoord2(
    seed: number,
    xPrimed: number,
    yPrimed: number,
    xd: number,
    yd: number,
  ): number {
    let hash = seed ^ xPrimed ^ yPrimed
    hash = Math.imul(hash, 0x27d4eb2d)
    hash ^= hash >> 15
    hash &= 127 << 1
    const xg = GRADIENTS_2D[hash] ?? 0
    const yg = GRADIENTS_2D[hash | 1] ?? 0
    return xd * xg + yd * yg
  }
}
