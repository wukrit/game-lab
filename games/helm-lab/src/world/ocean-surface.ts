// Port of games/helm-lab/ocean_surface.gd's clipmap builder.
//
// The surface is one indexed `BufferGeometry` shaped as a seven-level nested clipmap: a 1.25 m
// solid inner square for the water a hull can actually touch, then six rings that each double
// the extent and the cell size, out to a 1280 m horizon. Every ring seam is stitched with
// three-triangle fans, so the finer level's vertices are all reused: there is not one T-junction
// (and therefore no crack or shimmer) at +-20, +-40, +-80, +-160, +-320 or +-640 m.
//
// Vertices are shared through an index buffer: adjacent quads, fan midpoints and the seams
// between neighbouring clipmap levels all resolve to one vertex, so the seven levels upload
// 5,889 unique vertices instead of 34,944 duplicated corners (83% fewer). The triangle list and
// cell positions are unchanged (11,648 triangles, 34,944 indices), so the shader sees exactly
// the same surface while the vertex stage runs 83% fewer times.
//
// The ladder geometry depends only on the constants below, never on the sea state or the ship,
// so the first build commits one geometry and every reset reuses it in ~0 ms.

import { Box3, BufferGeometry, Float32BufferAttribute, Sphere, Vector3 } from 'three/webgpu'

/** L0 inner square half-extent, metres. */
export const INNER_HALF_EXTENT = 20
/** L0 cell size, metres. */
export const INNER_CELL_SIZE = 1.25
/** Each ring is exactly 32 cells across with a 16-cell hole. */
export const RING_CELLS_PER_AXIS = 32
/** Seven levels: L0 inner square plus six rings. L6 reaches 1280 m. */
export const LEVEL_COUNT = 7
/** Lattice step the patch is snapped to; a multiple of the 1.25 / 2.5 / 5 m cells. */
export const OCEAN_SNAP_STEP = 5
/** Every clipmap vertex sits on a 0.625 m lattice: half of L0's cell. */
export const VERTEX_LATTICE = 0.625
const VERTEX_KEY_BIAS = 131072
const VERTEX_KEY_STRIDE = 262144
/** The farthest ring reaches 1280 m; the bounds comfortably contain its flat haze. */
export const OCEAN_WORLD_HALF_EXTENT = 1300
/** Covers the 1280 m ring's 1,810 m corner radius plus the vertex displacement. */
export const OCEAN_BOUNDING_RADIUS = 2000

export interface OceanOrigin {
  x: number
  z: number
}

let cachedGeometry: BufferGeometry | null = null

/**
 * Merge the whole clipmap ladder into one indexed surface: L0's solid square, then rings
 * L1..L6. The returned geometry is cached for the life of the page, so resets never rebuild it
 * and callers must not dispose it.
 */
export function getOceanGeometry(): BufferGeometry {
  if (cachedGeometry === null) cachedGeometry = buildOceanGeometry()
  return cachedGeometry
}

/** Build a fresh copy of the ladder (tests and diagnostics); gameplay uses `getOceanGeometry`. */
export function buildOceanGeometry(): BufferGeometry {
  const positions: number[] = []
  const indices: number[] = []
  const lookup = new Map<number, number>()

  const appendVertex = (x: number, z: number): number => {
    const ix = Math.round(x / VERTEX_LATTICE)
    const iz = Math.round(z / VERTEX_LATTICE)
    const key = (ix + VERTEX_KEY_BIAS) * VERTEX_KEY_STRIDE + (iz + VERTEX_KEY_BIAS)
    const existing = lookup.get(key)
    if (existing !== undefined) return existing
    const index = positions.length / 3
    positions.push(x, 0, z)
    lookup.set(key, index)
    return index
  }

  // Three's front face is counter-clockwise when the geometric normal points at the viewer,
  // so a horizontal triangle is emitted with (b - a) x (c - a) pointing along +Y.
  const addTriangle = (
    ax: number,
    az: number,
    bx: number,
    bz: number,
    cx: number,
    cz: number,
  ): void => {
    const crossY = (bz - az) * (cx - ax) - (bx - ax) * (cz - az)
    const ia = appendVertex(ax, az)
    const ib = appendVertex(bx, bz)
    const ic = appendVertex(cx, cz)
    indices.push(ia)
    if (crossY < 0) {
      indices.push(ic, ib)
    } else {
      indices.push(ib, ic)
    }
  }

  const addQuad = (x0: number, z0: number, cell: number): void => {
    const x1 = x0 + cell
    const z1 = z0 + cell
    addTriangle(x0, z0, x1, z0, x1, z1)
    addTriangle(x0, z0, x1, z1, x0, z1)
  }

  // L0: the solid 40 x 40 m inner square at 1.25 m (32 x 32 quads, 2,048 triangles).
  const innerCells = Math.round((INNER_HALF_EXTENT * 2) / INNER_CELL_SIZE)
  for (let ix = 0; ix < innerCells; ix++) {
    for (let iz = 0; iz < innerCells; iz++) {
      const x0 = -INNER_HALF_EXTENT + ix * INNER_CELL_SIZE
      const z0 = -INNER_HALF_EXTENT + iz * INNER_CELL_SIZE
      addQuad(x0, z0, INNER_CELL_SIZE)
    }
  }

  // One ring level: a 32 x 32 cell annulus whose 16 x 16 cell hole is filled by the level
  // inside. Quads touching a hole edge share that edge with the finer level, whose cells are
  // half as wide, so the edge is split at its midpoint and fanned into three triangles.
  const holeLo = RING_CELLS_PER_AXIS / 4
  const holeHi = (RING_CELLS_PER_AXIS * 3) / 4
  for (let level = 1; level < LEVEL_COUNT; level++) {
    const levelScale = 2 ** level
    const cell = INNER_CELL_SIZE * levelScale
    const outer = INNER_HALF_EXTENT * levelScale
    const halfCell = cell * 0.5
    for (let ix = 0; ix < RING_CELLS_PER_AXIS; ix++) {
      for (let iz = 0; iz < RING_CELLS_PER_AXIS; iz++) {
        const inX = ix >= holeLo && ix < holeHi
        const inZ = iz >= holeLo && iz < holeHi
        if (inX && inZ) continue
        const x0 = -outer + ix * cell
        const z0 = -outer + iz * cell
        const x1 = x0 + cell
        const z1 = z0 + cell
        if (iz === holeLo - 1 && inX) {
          // North of the hole: the south edge is the seam. Fan from the far corner so no
          // triangle collapses onto the collinear seam (M sits on the inner edge).
          const midX = x0 + halfCell
          addTriangle(x0, z0, x1, z0, x1, z1)
          addTriangle(x0, z0, x1, z1, midX, z1)
          addTriangle(x0, z0, midX, z1, x0, z1)
        } else if (iz === holeHi && inX) {
          // South of the hole: the north edge is the seam.
          const midX = x0 + halfCell
          addTriangle(x1, z1, x0, z1, x0, z0)
          addTriangle(x1, z1, x0, z0, midX, z0)
          addTriangle(x1, z1, midX, z0, x1, z0)
        } else if (ix === holeLo - 1 && inZ) {
          // West of the hole: the east edge is the seam.
          const midZ = z0 + halfCell
          addTriangle(x0, z1, x0, z0, x1, z0)
          addTriangle(x0, z1, x1, z0, x1, midZ)
          addTriangle(x0, z1, x1, midZ, x1, z1)
        } else if (ix === holeHi && inZ) {
          // East of the hole: the west edge is the seam.
          const midZ = z0 + halfCell
          addTriangle(x1, z0, x1, z1, x0, z1)
          addTriangle(x1, z0, x0, z1, x0, midZ)
          addTriangle(x1, z0, x0, midZ, x0, z0)
        } else {
          addQuad(x0, z0, cell)
        }
      }
    }
  }

  const normals = new Float32Array((positions.length / 3) * 3)
  for (let i = 0; i < normals.length; i += 3) normals[i + 1] = 1

  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geometry.setAttribute('normal', new Float32BufferAttribute(normals, 3))
  geometry.setIndex(indices)
  // The ocean follows the hull and its vertex stage displaces up to ~3 m; a huge static bound
  // keeps the mesh out of the frustum-culling path no matter where the patch is snapped.
  geometry.boundingBox = new Box3(
    new Vector3(-OCEAN_WORLD_HALF_EXTENT, -16, -OCEAN_WORLD_HALF_EXTENT),
    new Vector3(OCEAN_WORLD_HALF_EXTENT, 16, OCEAN_WORLD_HALF_EXTENT),
  )
  geometry.boundingSphere = new Sphere(new Vector3(0, 0, 0), OCEAN_BOUNDING_RADIUS)
  return geometry
}

/**
 * Snap a hull position to the world lattice. The shader receives the snapped origin, so every
 * vertex keeps its wave phase between snaps even though the mesh follows the ship.
 */
export function snapOceanOrigin(x: number, z: number): OceanOrigin {
  return {
    x: Math.floor(x / OCEAN_SNAP_STEP) * OCEAN_SNAP_STEP,
    z: Math.floor(z / OCEAN_SNAP_STEP) * OCEAN_SNAP_STEP,
  }
}
