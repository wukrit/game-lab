// Port of games/helm-lab/headsail_layout.gd and the three ship-geometry builders from view.gd.
//
// Headsail design anchors and the local-to-ship affine transform.
//
// The cloth mesh is built in unit space: head (0,0), tack (0,-1), clew (1,-CLEW_V). A naive
// basis from (chord, luff, normal) mirrors the sail aft/up, so the three anchors are solved
// explicitly:
//
//   origin = head
//   across = (clew - head) - CLEW_V * (tack - head)
//   down   = head - tack
//   normal = across x down, flipped toward the windward side
//
// Then local (0,0) -> head, (0,-1) -> tack, (1,-CLEW_V) -> clew exactly. The shader bellies
// along local -Z, so the basis Z axis points to windward: the canvas fills away from the wind,
// the same convention the braced square sails use.

import { BufferGeometry, Float32BufferAttribute, Matrix4, Vector3 } from 'three/webgpu'

export const CLEW_V = 0.45
export const LOCAL_HEAD = new Vector3(0, 0, 0)
export const LOCAL_TACK = new Vector3(0, -1, 0)
export const LOCAL_CLEW = new Vector3(1, -CLEW_V, 0)

export const INNER_STAY_FRACTION = 0.49

export interface HeadsailEnd {
  /** Head as a fraction from the stay top toward the bottom. */
  head: number
  /** Tack as a fraction from the stay top toward the bottom. */
  tack: number
}

export interface HeadsailClewAnchor {
  /** Fraction of the half beam to leeward. */
  x: number
  /** Fraction of the foremast height above deck. */
  y: number
  /** Fraction of hull length ahead of the foremast. */
  z: number
}

export interface HeadsailCut {
  outer: HeadsailEnd
  outerClew: HeadsailClewAnchor
  outerBelly: number
  inner?: HeadsailEnd
  innerClew?: HeadsailClewAnchor
  innerBelly?: number
  innerStayFraction?: number
}

/**
 * Per-class cuts. `outer`/`inner` are the occupied fractions of their stays (head, tack).
 * Each clew is (x as a fraction of the half beam to leeward, y as a fraction of the foremast
 * height above the deck, z as a fraction of hull length ahead of the foremast). The belly is
 * the local cloth camber in metres (a staysail is flatter than the big jib).
 */
export const CUTS: Record<'sloop' | 'brigantine' | 'galleon', HeadsailCut> = {
  sloop: {
    outer: { head: 0.32, tack: 0.86 },
    outerClew: { x: 0.16, y: 0.2, z: 0.26 },
    outerBelly: 0.5,
    inner: { head: 0.7, tack: 0.96 },
    innerClew: { x: 0.05, y: 0.12, z: 0.06 },
    innerBelly: 0.08,
  },
  brigantine: {
    outer: { head: 0.4, tack: 0.84 },
    outerClew: { x: 0.16, y: 0.2, z: 0.29 },
    outerBelly: 0.5,
  },
  galleon: {
    outer: { head: 0.46, tack: 0.82 },
    outerClew: { x: 0.16, y: 0.22, z: 0.32 },
    outerBelly: 0.5,
  },
}

/**
 * The concept fleet's original cut, kept only so the review rig can render the diagnostic
 * "cut only" cell against the real pre-fit geometry. Never selected by gameplay.
 */
export const LEGACY: HeadsailCut = {
  outer: { head: 0.24, tack: 0.86 },
  outerClew: { x: 0.16, y: 0.28, z: 0.015 },
  outerBelly: 0.58,
  inner: { head: 0.28, tack: 0.86 },
  innerClew: { x: 0.2, y: 0.32, z: 0.03 },
  innerBelly: 0.58,
  innerStayFraction: 0.18,
}

export function cut(preset: string, legacy = false): HeadsailCut {
  if (legacy) return LEGACY
  return CUTS[preset as keyof typeof CUTS] ?? CUTS.sloop
}

/** +1 / -1 for the apparent-wind x component; +1 when the air is calm. */
export function sideFromWind(windTo: Vector3): number {
  if (Math.abs(windTo.x) > 0.001) return Math.sign(windTo.x)
  return 1
}

/**
 * The lee side of the jib is the side the *ship-relative* wind blows toward. The telemetry's
 * apparent wind is a world vector, so a heading change has to be removed first; using its world
 * x leaves the clew on the old side after a tack.
 */
export function headsailSideForWind(windTo: Vector3, yaw: number, fallback = 1): number {
  const local = windTo.clone().applyAxisAngle(new Vector3(0, 1, 0), -yaw)
  if (Math.abs(local.x) > 0.2) return Math.sign(local.x)
  if (Math.abs(windTo.x) > 0.001) return Math.sign(windTo.x)
  return fallback
}

export interface HeadsailBasis {
  origin: Vector3
  across: Vector3
  down: Vector3
  normal: Vector3
  /** `origin`, `across`, `down`, `normal` as a local-to-ship matrix. */
  matrix: Matrix4
}

export interface HeadsailSpec {
  kind: 'outer' | 'inner'
  head: Vector3
  tack: Vector3
  clew: Vector3
  stayTop: Vector3
  stayBottom: Vector3
  side: number
  /** Local cloth camber in metres. */
  belly: number
  basis: HeadsailBasis
  luffLength: number
  stayLength: number
  clewFraction: number
}

export interface HeadsailBuildOptions {
  count: number
  length: number
  beam: number
  deckY: number
  foreZ: number
  foreH: number
  bowspritTip: Vector3
  windTo: Vector3
  preset?: string
  sideOverride?: number
  legacy?: boolean
}

/** Build the per-class jib/staysail anchors and their local-to-ship bases. */
export function buildHeadsails(options: HeadsailBuildOptions): HeadsailSpec[] {
  const { length, beam, deckY, foreZ, foreH } = options
  const legacy = options.legacy ?? false
  const data = cut(options.preset ?? 'sloop', legacy)
  let side = options.sideOverride ?? 0
  if (Math.abs(side) < 0.001) side = sideFromWind(options.windTo)

  const sails: HeadsailSpec[] = []
  const outerTop = new Vector3(0, deckY + foreH * 0.95, foreZ)
  const outerBottom = options.bowspritTip.clone()
  const outerHead = outerTop.clone().lerp(outerBottom, data.outer.head)
  const outerTack = outerTop.clone().lerp(outerBottom, data.outer.tack)
  const outerClew = new Vector3(
    beam * 0.5 * data.outerClew.x * side,
    deckY + foreH * data.outerClew.y,
    foreZ - length * data.outerClew.z,
  )
  sails.push(
    makeSail(
      'outer',
      outerHead,
      outerTack,
      outerClew,
      outerTop,
      outerBottom,
      side,
      data.outerBelly,
      legacy,
    ),
  )

  if (options.count >= 2) {
    const stayFraction = legacy
      ? (LEGACY.innerStayFraction ?? INNER_STAY_FRACTION)
      : INNER_STAY_FRACTION
    const innerTop = new Vector3(0, deckY + foreH * 0.62, foreZ)
    const innerBottom = new Vector3(0, deckY + 0.55, foreZ - length * stayFraction)
    const inner = data.inner ?? { head: 0.28, tack: 0.86 }
    const innerClewAnchor = data.innerClew ?? { x: 0.2, y: 0.32, z: 0.03 }
    const innerHead = innerTop.clone().lerp(innerBottom, inner.head)
    const innerTack = innerTop.clone().lerp(innerBottom, inner.tack)
    const innerClew = new Vector3(
      beam * 0.5 * innerClewAnchor.x * side,
      deckY + foreH * innerClewAnchor.y,
      foreZ - length * innerClewAnchor.z,
    )
    sails.push(
      makeSail(
        'inner',
        innerHead,
        innerTack,
        innerClew,
        innerTop,
        innerBottom,
        side,
        data.innerBelly ?? 0.2,
        legacy,
      ),
    )
  }

  return sails
}

function makeSail(
  kind: 'outer' | 'inner',
  head: Vector3,
  tack: Vector3,
  clew: Vector3,
  stayTop: Vector3,
  stayBottom: Vector3,
  side: number,
  belly: number,
  legacy: boolean,
): HeadsailSpec {
  const across = new Vector3().subVectors(clew, head)
  across.addScaledVector(new Vector3().subVectors(tack, head), -CLEW_V)
  const down = new Vector3().subVectors(head, tack)
  const normal = new Vector3().crossVectors(across, down)
  const windward = new Vector3(side, 0, 0)
  if (normal.lengthSq() < 1e-8) {
    normal.set(-side, 0, 0)
  } else {
    normal.normalize()
    // The cloth shader bellies along local -Z, so the basis Z axis must point to windward:
    // the canvas then fills away from the wind. Legacy keeps the concept fleet's leeward
    // orientation for the before proof.
    if (legacy) {
      if (normal.dot(windward) < 0) normal.negate()
    } else if (normal.dot(windward) > 0) {
      normal.negate()
    }
  }
  const matrix = new Matrix4().makeBasis(across, down, normal).setPosition(head)
  return {
    kind,
    head,
    tack,
    clew,
    stayTop,
    stayBottom,
    side,
    belly,
    basis: { origin: head, across, down, normal, matrix },
    luffLength: head.distanceTo(tack),
    stayLength: stayTop.distanceTo(stayBottom),
    clewFraction: clew.distanceTo(head) / Math.max(head.distanceTo(tack), 0.001),
  }
}

export function toWorld(sail: HeadsailSpec, local: Vector3): Vector3 {
  return local.clone().applyMatrix4(sail.basis.matrix)
}

/** True when both ends of the luff sit on the finite stay segment, not its infinite line. */
export function luffOnStay(sail: HeadsailSpec, epsilon = 0.002): boolean {
  const stayDir = new Vector3().subVectors(sail.stayBottom, sail.stayTop).normalize()
  const luffDir = new Vector3().subVectors(sail.tack, sail.head).normalize()
  if (luffDir.cross(stayDir).length() > 0.0005) return false
  const span = sail.stayTop.distanceTo(sail.stayBottom)
  const h = sail.stayTop.distanceTo(sail.head)
  const t = sail.stayTop.distanceTo(sail.tack)
  return h >= -epsilon && t <= span + epsilon && t >= h - epsilon
}

// --- Geometry builders ---------------------------------------------------------------------

/** Distance helpers shared by both cloth builders. */
function clothUv2(xScale: number, hemd: number): [number, number] {
  return [Math.max(xScale, 0.0001), hemd]
}

function squareHemd(u: number, v: number): number {
  return Math.min(u, 1 - u, v, 1 - v)
}

/**
 * Distance to the jib's real edges: luff (u = 0), leech (head -> clew) and foot
 * (tack -> clew).
 */
export function jibHemd(u: number, v: number): number {
  const dLuff = u
  const dLeech = Math.abs(CLEW_V * u - v) / Math.sqrt(1 + CLEW_V * CLEW_V)
  const dFoot = Math.abs((1 - CLEW_V) * u + v - 1) / Math.sqrt(1 + (1 - CLEW_V) ** 2)
  return Math.min(dLuff, dLeech, dFoot)
}

interface ClothBuffers {
  positions: number[]
  normals: number[]
  uvs: number[]
  uv1s: number[]
}

function clothBuffers(): ClothBuffers {
  return { positions: [], normals: [], uvs: [], uv1s: [] }
}

function pushClothVertex(
  buffers: ClothBuffers,
  x: number,
  y: number,
  u: number,
  v: number,
  xScale: number,
  hemd: number,
): void {
  buffers.positions.push(x, y, 0)
  // The sail is a zero-thickness sheet with cull-disabled materials; a consistent +Z normal
  // lets either face select the same view-facing cel band.
  buffers.normals.push(0, 0, 1)
  buffers.uvs.push(u, v)
  const uv2 = clothUv2(xScale, hemd)
  buffers.uv1s.push(uv2[0], uv2[1])
}

/**
 * Square course cloth: a subdivided quad in the ship's XY plane, x in [-0.5, 0.5] and
 * y in [-1, 0]. UV v = 0 along the yardarm. `uv1` (Godot's UV2 channel) carries the local
 * x scale (1 for a rectangle) and the true edge distance, so the shader can bind the same hem
 * on a square sail and a triangular jib.
 */
export function buildSquareSailGeometry(columns: number, rows: number): BufferGeometry {
  const cols = Math.max(1, Math.floor(columns))
  const rws = Math.max(1, Math.floor(rows))
  const buffers = clothBuffers()
  for (let i = 0; i < cols; i++) {
    for (let j = 0; j < rws; j++) {
      const u0 = i / cols
      const u1 = (i + 1) / cols
      const v0 = j / rws
      const v1 = (j + 1) / rws
      const p00x = u0 - 0.5
      const p10x = u1 - 0.5
      pushClothVertex(buffers, p00x, -v0, u0, v0, 1, squareHemd(u0, v0))
      pushClothVertex(buffers, p10x, -v0, u1, v0, 1, squareHemd(u1, v0))
      pushClothVertex(buffers, p10x, -v1, u1, v1, 1, squareHemd(u1, v1))
      pushClothVertex(buffers, p00x, -v0, u0, v0, 1, squareHemd(u0, v0))
      pushClothVertex(buffers, p10x, -v1, u1, v1, 1, squareHemd(u1, v1))
      pushClothVertex(buffers, p00x, -v1, u0, v1, 1, squareHemd(u0, v1))
    }
  }
  return commitCloth(buffers)
}

/**
 * Triangular headsail in the same unit cloth construction as the square sail: head at (0,0),
 * tack at (0,-1), clew at (1,-0.45). Rows always include the clew's own v (the old equal
 * eight-row grid never landed on it, so the rendered corner missed its design anchor).
 * `uv1` carries the row's local x scale and the true distance to the leech/luff/foot.
 */
export function buildHeadsailGeometry(columns: number, rows: number): BufferGeometry {
  const cols = Math.max(1, Math.floor(columns))
  const rws = Math.max(1, Math.floor(rows))
  const vRows: number[] = []
  for (let j = 0; j <= rws; j++) vRows.push(j / rws)
  vRows.push(CLEW_V)
  vRows.sort((a, b) => a - b)

  const buffers = clothBuffers()
  for (let j = 0; j < vRows.length - 1; j++) {
    const v0 = vRows[j]
    const v1 = vRows[j + 1]
    if (v0 === undefined || v1 === undefined) continue
    if (v1 - v0 < 0.00001) continue
    const um0 = Math.min(v0 / CLEW_V, (1 - v0) / (1 - CLEW_V))
    const um1 = Math.min(v1 / CLEW_V, (1 - v1) / (1 - CLEW_V))
    if (um0 < 0.0001 && um1 < 0.0001) continue
    for (let i = 0; i < cols; i++) {
      const f0 = i / cols
      const f1 = (i + 1) / cols
      pushClothVertex(buffers, f0 * um0, -v0, f0, v0, um0, jibHemd(f0, v0))
      pushClothVertex(buffers, f1 * um0, -v0, f1, v0, um0, jibHemd(f1, v0))
      pushClothVertex(buffers, f1 * um1, -v1, f1, v1, um1, jibHemd(f1, v1))
      pushClothVertex(buffers, f0 * um0, -v0, f0, v0, um0, jibHemd(f0, v0))
      pushClothVertex(buffers, f1 * um1, -v1, f1, v1, um1, jibHemd(f1, v1))
      pushClothVertex(buffers, f0 * um1, -v1, f0, v1, um1, jibHemd(f0, v1))
    }
  }
  return commitCloth(buffers)
}

function commitCloth(buffers: ClothBuffers): BufferGeometry {
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(buffers.positions, 3))
  geometry.setAttribute('normal', new Float32BufferAttribute(buffers.normals, 3))
  geometry.setAttribute('uv', new Float32BufferAttribute(buffers.uvs, 2))
  // Three's `uv1` is the second UV set; Godot's UV2.
  geometry.setAttribute('uv1', new Float32BufferAttribute(buffers.uv1s, 2))
  geometry.computeBoundingSphere()
  return geometry
}

/**
 * Vertical pennant streaming along -Z: base edge at the masthead, tapered tip. Subdivided along
 * its length so a per-vertex bend resolves as a curve rather than a rigid triangle.
 */
export function buildPennantGeometry(
  length: number,
  height: number,
  segments = 12,
): BufferGeometry {
  const count = Math.max(1, Math.floor(segments))
  const tipY = -height * 0.15
  const positions: number[] = []
  const normals: number[] = []

  const push = (x: number, y: number, z: number): void => {
    positions.push(x, y, z)
    normals.push(1, 0, 0)
  }

  for (let i = 0; i < count; i++) {
    const t0 = i / count
    const t1 = (i + 1) / count
    const centre0 = lerp(0, tipY, t0)
    const centre1 = lerp(0, tipY, t1)
    const half0 = height * 0.5 * (1 - t0)
    const half1 = height * 0.5 * (1 - t1)
    const top0y = centre0 + half0
    const bot0y = centre0 - half0
    const top1y = centre1 + half1
    const bot1y = centre1 - half1
    const z0 = -length * t0
    const z1 = -length * t1
    // Winding matches Three's counter-clockwise front face in the +X view.
    push(0, top0y, z0)
    push(0, bot0y, z0)
    push(0, top1y, z1)
    if (i < count - 1) {
      push(0, bot0y, z0)
      push(0, bot1y, z1)
      push(0, top1y, z1)
    }
  }

  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geometry.setAttribute('normal', new Float32BufferAttribute(normals, 3))
  geometry.computeBoundingSphere()
  return geometry
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t
}
