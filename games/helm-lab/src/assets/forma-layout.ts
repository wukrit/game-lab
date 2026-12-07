// Port of games/helm-lab/forma_layout.gd: the shared layout contract between the Forma-authored
// models and the runtime rig.
//
// The .glb hulls are authored at each preset's nominal dimensions. The tuning panel can change
// hull length/beam/draft and mast count before a reset, so the runtime maps the static hull from
// nominal to the configured dimensions and rebuilds the mast assembly from the active layout.
// This module is deliberately small and testable: the scene builders and tests use the same
// numbers, so a tuned hull, its oars, yards, shrouds and stays cannot silently disagree.
//
// Conventions: right-handed, +Y up, -Z forward, 1 world unit = 1 metre. This is the same frame
// the Godot project uses, so every formula below keeps its original axis signs.

import { Matrix4, Vector3 } from 'three/webgpu'
import brigantinePreset from '../presets/brigantine.json'
import galleonPreset from '../presets/galleon.json'
import sloopPreset from '../presets/sloop.json'
import { clamp, clampInt, degToRad, lerp } from '../sim/math.ts'
import type { ShipConfig, ShipPresetId } from '../sim/types.ts'

export const SHIP_PRESET_IDS = ['sloop', 'brigantine', 'galleon'] as const

export interface NominalDims {
  readonly length: number
  readonly beam: number
  readonly draft: number
  /** Authored deck height above the waterline, metres. */
  readonly deck: number
}

/** Per-class plan-view taper: (stern width, midship station, bow width). */
const TAPER: Record<ShipPresetId, readonly [number, number, number]> = {
  sloop: [0.66, 0.55, 0.05],
  brigantine: [0.73, 0.52, 0.04],
  galleon: [0.8, 0.5, 0.06],
}

/** (z fraction in the ship frame, mast height / hull length). */
const MAST_LAYOUT: Record<1 | 2 | 3, readonly (readonly [number, number])[]> = {
  1: [[-0.05, 0.95]],
  2: [
    [-0.26, 0.95],
    [0.1, 0.95],
  ],
  3: [
    [-0.3, 0.94],
    [0.0, 0.95],
    [0.24, 0.86],
  ],
}

const BOWSPRIT_FACTOR: Record<ShipPresetId, number> = {
  sloop: 0.36,
  brigantine: 0.4,
  galleon: 0.42,
}

function deckYForDraft(draft: number): number {
  return Math.max(0.55, draft * 0.72)
}

const NOMINAL: Record<ShipPresetId, NominalDims> = {
  sloop: {
    length: Math.max(1, sloopPreset.hull_length),
    beam: Math.max(0.1, sloopPreset.hull_beam),
    draft: Math.max(0.1, sloopPreset.hull_draft),
    deck: deckYForDraft(sloopPreset.hull_draft),
  },
  brigantine: {
    length: Math.max(1, brigantinePreset.hull_length),
    beam: Math.max(0.1, brigantinePreset.hull_beam),
    draft: Math.max(0.1, brigantinePreset.hull_draft),
    deck: deckYForDraft(brigantinePreset.hull_draft),
  },
  galleon: {
    length: Math.max(1, galleonPreset.hull_length),
    beam: Math.max(0.1, galleonPreset.hull_beam),
    draft: Math.max(0.1, galleonPreset.hull_draft),
    deck: deckYForDraft(galleonPreset.hull_draft),
  },
}

export function isShipPresetId(value: string): value is ShipPresetId {
  return value === 'sloop' || value === 'brigantine' || value === 'galleon'
}

/** Preset id of a live config, falling back to the sloop for unknown resource names. */
export function presetId(config: ShipConfig): ShipPresetId {
  return isShipPresetId(config.preset) ? config.preset : 'sloop'
}

/** Authored dimensions for a preset; every tuned value is measured against these. */
export function nominalDims(preset: ShipPresetId): NominalDims {
  return NOMINAL[preset]
}

/** Authored deck height above the waterline, metres. */
export function deckY(config: ShipConfig): number {
  return deckYForDraft(Math.max(0.1, config.hull_draft))
}

export interface HullTransform {
  readonly sx: number
  readonly sy: number
  readonly sz: number
  /** Vertical translation that seats the authored deck on the configured deck line. */
  readonly oy: number
}

/**
 * Maps the nominal authored hull into the tuned config. X/Z scale by beam/length. Y is solved
 * so the authored deck lands exactly on the configured deck and the authored keel on -draft.
 */
export function hullTransform(config: ShipConfig): HullTransform {
  const nom = nominalDims(presetId(config))
  const length = Math.max(1, config.hull_length)
  const beam = Math.max(0.1, config.hull_beam)
  const draft = Math.max(0.1, config.hull_draft)
  const deck = deckYForDraft(draft)
  const sx = beam / nom.beam
  const sz = length / nom.length
  const sy = (deck + draft) / Math.max(nom.deck + nom.draft, 0.001)
  const oy = deck - nom.deck * sy
  return { sx, sy, sz, oy }
}

/** The same mapping as a Three matrix; `target` lets callers avoid allocating on rebuilds. */
export function hullMatrix(config: ShipConfig, target: Matrix4 = new Matrix4()): Matrix4 {
  const t = hullTransform(config)
  target.makeScale(t.sx, t.sy, t.sz)
  target.setPosition(0, t.oy, 0)
  return target
}

/** Mast girth scale, clamped so a narrow hull never pinches the rigging to nothing. */
export function mastFat(config: ShipConfig): number {
  const nom = nominalDims(presetId(config))
  const beam = Math.max(0.1, config.hull_beam)
  return clamp(Math.sqrt(beam / Math.max(nom.beam, 0.001)), 0.78, 1.35)
}

export interface MastStation {
  /** Ship-frame Z of the mast step, metres (negative is forward). */
  readonly z: number
  /** Mast height above the deck, metres. */
  readonly height: number
}

/** Mast steps for 1-3 masts, scaled from the hull length exactly as the Godot layout. */
export function mastLayout(mastCount: number, length: number): MastStation[] {
  const count = clampInt(Math.trunc(mastCount), 1, 3) as 1 | 2 | 3
  const stations: MastStation[] = []
  for (const entry of MAST_LAYOUT[count]) {
    stations.push({ z: entry[0] * length, height: entry[1] * length })
  }
  return stations
}

export interface Quarterdeck {
  readonly height: number
  readonly length: number
  readonly z: number
}

/** The Forma quarterdeck is authored at the preset's nominal length and scaled with the hull Y. */
export function quarterdeck(config: ShipConfig): Quarterdeck {
  const nom = nominalDims(presetId(config))
  const length = Math.max(1, config.hull_length)
  const authoredHeight = Math.max(0.28, nom.length * 0.032)
  const hullScaleY = hullTransform(config).sy
  return {
    height: authoredHeight * hullScaleY,
    length: length * 0.22,
    z: length * 0.31,
  }
}

/** Wheel hub in ship-local space (the rim spins around this point). */
export function wheelPivot(config: ShipConfig): Vector3 {
  const beam = Math.max(0.1, config.hull_beam)
  const deck = deckY(config)
  const qd = quarterdeck(config)
  const wheelRadius = clamp(beam * 0.17, 0.34, 0.72)
  return new Vector3(0, deck + qd.height + wheelRadius * 0.95, qd.z + qd.length * 0.02)
}

/** Forestay anchor on the scaled authored bowsprit. */
export function bowspritTip(config: ShipConfig): Vector3 {
  const preset = presetId(config)
  const nom = nominalDims(preset)
  const factor = BOWSPRIT_FACTOR[preset]
  const alpha = degToRad(20)
  const bowLength = nom.length * factor
  const local = new Vector3(
    0,
    nom.deck + 0.06 + Math.sin(alpha) * bowLength,
    -(nom.length * 0.42 + Math.cos(alpha) * bowLength),
  )
  return local.applyMatrix4(hullMatrix(config))
}

export interface RudderTransform {
  /** Pivot at the stern stock, ship-local. */
  readonly position: Vector3
  /** Authored foil scale so the blade keeps the old dimensions on every hull. */
  readonly scale: Vector3
}

/** Hinged stern rudder mount, ported from `view.gd` (pivot at the stock, foil scaled to draft). */
export function rudderTransform(config: ShipConfig): RudderTransform {
  const length = Math.max(1, config.hull_length)
  const draft = Math.max(0.1, config.hull_draft)
  return {
    position: new Vector3(0, -draft * 0.12, length * 0.5 + 0.02),
    scale: new Vector3(1, draft * 0.92, length * 0.1),
  }
}

/** The rudder mount as one stem-space matrix (scale about the stock, no rotation). */
export function rudderMatrix(config: ShipConfig, target: Matrix4 = new Matrix4()): Matrix4 {
  const t = rudderTransform(config)
  target.makeScale(t.scale.x, t.scale.y, t.scale.z)
  target.setPosition(t.position.x, t.position.y, t.position.z)
  return target
}

function smoothStep01(x: number): number {
  const t = clamp(x, 0, 1)
  return t * t * (3 - 2 * t)
}

/**
 * Half-width of the real hull at a ship-frame Z, using the class's authored taper. The sweep oars
 * use this instead of one sloop taper for every ship.
 */
export function sweepHalfWidth(
  preset: ShipPresetId,
  z: number,
  length: number,
  beam: number,
): number {
  const params = TAPER[preset]
  const s = clamp((length * 0.5 - z) / Math.max(length, 0.001), 0, 1)
  const mid = clamp(params[1], 0.05, 0.95)
  const full = smoothStep01(s / mid)
  const bow = smoothStep01((s - mid) / Math.max(1 - mid, 0.001))
  const taper = params[0] + (1 - params[0]) * full - (1 - params[2]) * bow
  return beam * 0.5 * taper
}

// ---------------------------------------------------------------------------------------------
// Hull-surface queries. The authored hull loft is scanned once per hull + tuned transform, then
// per-station silhouette envelopes are memoised. `oarStations` / `bowSprayAnchor` call this a
// few dozen times per build, so the cache keeps a ship swap in the low milliseconds.
// ---------------------------------------------------------------------------------------------

interface SideEnvelope {
  /** Sorted Y rows of the outer planking, metres. */
  readonly ys: number[]
  /** Outer |x| at each Y row, metres. */
  readonly xs: number[]
  readonly outer: number
}

interface StationEnvelope {
  readonly outerPos: number
  readonly outerNeg: number
  readonly pos: SideEnvelope
  readonly neg: SideEnvelope
}

interface HullWorldCache {
  key: string
  readonly world: Float32Array
  readonly stations: number[]
  readonly envelopes: Map<number, StationEnvelope>
}

const hullWorldCaches = new WeakMap<object, HullWorldCache>()
const STATION_TOLERANCE = 0.006
const STATION_ROUND = 10_000

function hullCacheKey(config: ShipConfig): string {
  return `${presetId(config)}|${Math.max(1, config.hull_length)}|${Math.max(0.1, config.hull_beam)}|${Math.max(0.1, config.hull_draft)}`
}

function buildHullWorld(
  key: string,
  vertices: ArrayLike<number>,
  config: ShipConfig,
): HullWorldCache {
  const t = hullTransform(config)
  const count = Math.floor(vertices.length / 3)
  const world = new Float32Array(count * 3)
  for (let i = 0; i < count; i++) {
    const offset = i * 3
    world[offset] = (vertices[offset] ?? 0) * t.sx
    world[offset + 1] = (vertices[offset + 1] ?? 0) * t.sy + t.oy
    world[offset + 2] = (vertices[offset + 2] ?? 0) * t.sz
  }

  const unique = new Set<number>()
  for (let i = 0; i < count; i++) {
    unique.add(Math.round((world[i * 3 + 2] ?? 0) * STATION_ROUND) / STATION_ROUND)
  }
  const stations = [...unique].sort((a, b) => a - b)
  return { key, world, stations, envelopes: new Map() }
}

function ensureHullWorld(vertices: ArrayLike<number>, config: ShipConfig): HullWorldCache {
  const key = hullCacheKey(config)
  const cacheKey = vertices as unknown as object
  const cached = hullWorldCaches.get(cacheKey)
  if (cached !== undefined && cached.key === key) return cached
  const built = buildHullWorld(key, vertices, config)
  hullWorldCaches.set(cacheKey, built)
  return built
}

/** First index whose station is >= value. */
function lowerBound(stations: readonly number[], value: number): number {
  let lo = 0
  let hi = stations.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    const entry = stations[mid]
    if (entry === undefined || entry < value) lo = mid + 1
    else hi = mid
  }
  return lo
}

function stationEnvelope(cache: HullWorldCache, stationZ: number): StationEnvelope {
  const cached = cache.envelopes.get(stationZ)
  if (cached !== undefined) return cached

  let outerPos = 0
  let outerNeg = 0
  const world = cache.world
  const count = world.length / 3
  for (let i = 0; i < count; i++) {
    const offset = i * 3
    if (Math.abs((world[offset + 2] ?? 0) - stationZ) > STATION_TOLERANCE) continue
    const x = world[offset] ?? 0
    if (x > outerPos) outerPos = x
    else if (-x > outerNeg) outerNeg = -x
  }

  const envelope: StationEnvelope = {
    outerPos,
    outerNeg,
    pos: sideRows(world, stationZ, outerPos, 1),
    neg: sideRows(world, stationZ, outerNeg, -1),
  }
  cache.envelopes.set(stationZ, envelope)
  return envelope
}

/**
 * Rows within 15% of that side's maximum beam are the outer planking/sheer, so the deck plate and
 * inner bulwark face (well inside the envelope) cannot pull the result inboard.
 */
function sideRows(
  world: Float32Array,
  stationZ: number,
  outer: number,
  side: number,
): SideEnvelope {
  const rowMap = new Map<number, number>()
  if (outer <= 0) return { ys: [], xs: [], outer }
  const threshold = outer * 0.85
  const count = world.length / 3
  for (let i = 0; i < count; i++) {
    const offset = i * 3
    if (Math.abs((world[offset + 2] ?? 0) - stationZ) > STATION_TOLERANCE) continue
    const x = world[offset] ?? 0
    if (x * side <= 0) continue
    const lateral = Math.abs(x)
    if (lateral < threshold) continue
    const key = Math.round((world[offset + 1] ?? 0) / 0.002) * 0.002
    const previous = rowMap.get(key) ?? 0
    if (lateral > previous) rowMap.set(key, lateral)
  }

  const rows = [...rowMap.entries()].sort((a, b) => a[0] - b[0])
  const ys: number[] = []
  const xs: number[] = []
  for (const [y, x] of rows) {
    ys.push(y)
    xs.push(x)
  }
  return { ys, xs, outer }
}

function envelopeSurface(envelope: SideEnvelope, y: number): number {
  const { ys, xs } = envelope
  if (ys.length === 0 || xs.length === 0) return envelope.outer
  const firstY = ys[0]
  const lastY = ys[ys.length - 1]
  if (firstY === undefined || lastY === undefined) return envelope.outer
  if (y <= firstY) return xs[0] ?? envelope.outer
  if (y >= lastY) return xs[xs.length - 1] ?? envelope.outer
  for (let i = 1; i < ys.length; i++) {
    const hiY = ys[i]
    if (hiY === undefined || hiY < y) continue
    const loY = ys[i - 1]
    const loX = xs[i - 1]
    const hiX = xs[i]
    if (loY === undefined || loX === undefined || hiX === undefined) break
    const span = hiY - loY
    const t = span <= 1e-6 ? 0 : (y - loY) / span
    return lerp(loX, hiX, t)
  }
  return envelope.outer
}

function stationSurface(cache: HullWorldCache, stationZ: number, y: number): number {
  const station = stationEnvelope(cache, stationZ)
  const pos = envelopeSurface(station.pos, y)
  const neg = envelopeSurface(station.neg, y)
  return Math.max(pos, neg)
}

/**
 * |x| of the rendered hull side at a ship-frame (z, y), measured from the authored hull mesh
 * through the same hull transform the view applies. Brackets the two authored Z stations that
 * straddle `z` and interpolates their silhouettes, so the oar-port rings sit on the true outer
 * flank instead of a generous band's widest vertex.
 */
export function hullSideAt(
  vertices: ArrayLike<number> | null | undefined,
  config: ShipConfig,
  z: number,
  y: number,
): number {
  if (vertices == null || vertices.length < 3) return 0
  const cache = ensureHullWorld(vertices, config)
  const stations = cache.stations
  if (stations.length === 0) return 0

  const lowerIndex = lowerBound(stations, z + 0.0005) - 1
  const upperIndex = lowerBound(stations, z - 0.0005)
  const lowerStation = lowerIndex >= 0 ? stations[lowerIndex] : undefined
  const upperStation = upperIndex < stations.length ? stations[upperIndex] : undefined

  let lower = lowerStation
  let upper = upperStation
  if (lower === undefined) lower = upper
  if (upper === undefined) upper = lower
  if (lower === undefined || upper === undefined) return 0

  const lowerX = stationSurface(cache, lower, y)
  const upperX = stationSurface(cache, upper, y)
  const span = upper - lower
  if (span <= 0.0005) return Math.max(lowerX, upperX)
  const t = clamp((z - lower) / span, 0, 1)
  return lerp(lowerX, upperX, t)
}

export interface OarStation {
  /** -1 port, +1 starboard. */
  readonly side: -1 | 1
  /** Rowlock pivot just inboard of the bulwark, ship-local. */
  readonly pivot: Vector3
  /** |x| of the outer hull flank where the loom leaves the planking, metres. */
  readonly flankX: number
  /** Yaw for the oar-port ring: 0 faces +X, PI faces -X, following the plan-view flank slope. */
  readonly ringYaw: number
  /** Per-pair stroke phase stagger, cycles. */
  readonly stagger: number
  /** Oar length for this class, metres. */
  readonly oarLength: number
}

const ROWLOCK_LIFT = 0.1
const STAGGER_STEP = 0.018
const PIVOT_INSET = 0.95
const OARPORT_TANGENT_STEP = 0.12
const OARPORT_TANGENT_LIMIT = 0.85

/**
 * Rowlock stations for both banks, ported from `sweep_oars.gd::build`. Pivots follow the hull's
 * plan-view taper; the ring flank and its yaw come from the authored hull vertices, so a tuned
 * hull's sweeps always leave the visible planking.
 */
export function oarStations(
  config: ShipConfig,
  hullVertices?: ArrayLike<number> | null,
): OarStation[] {
  const length = Math.max(1, config.hull_length)
  const beam = Math.max(0.5, config.hull_beam)
  const mastCount = clampInt(Math.trunc(config.mast_count), 1, 3)

  let pairs = 5
  let oarLength = clamp(beam, 3.4, 3.8)
  let zMin = -0.24 * length
  let zMax = 0.18 * length
  if (mastCount === 2) {
    pairs = 6
    oarLength = clamp(beam * 0.92, 4.1, 4.7)
    zMin = -0.26 * length
    zMax = 0.2 * length
  } else if (mastCount >= 3) {
    pairs = 8
    oarLength = clamp(beam * 0.85, 5.0, 5.8)
    zMin = -0.28 * length
    zMax = 0.22 * length
  }

  const rowlockY = deckY(config) + ROWLOCK_LIFT
  const step = (zMax - zMin) / Math.max(pairs - 1, 1)
  const preset = presetId(config)
  const stations: OarStation[] = []

  for (let pair = 0; pair < pairs; pair++) {
    const z = zMin + step * pair
    const stagger = pair * STAGGER_STEP
    for (const side of [-1, 1] as const) {
      const hullHalf = sweepHalfWidth(preset, z, length, beam)
      const pivotX = side * hullHalf * PIVOT_INSET
      const surface = hullSideAt(hullVertices, config, z, rowlockY)
      const hasSurface = surface > 0
      const flankX = hasSurface ? surface : Math.abs(pivotX)

      // Yaw only (never roll or pitch): the ring's local +X is its outboard axis, so the yaw is
      // the local plan-view slope of the flank. At the bow and stern it follows the taper instead
      // of leaving the flange square to a curving side.
      let flankYaw = 0
      if (hasSurface) {
        const slopeA = hullSideAt(hullVertices, config, z + OARPORT_TANGENT_STEP, rowlockY)
        const slopeB = hullSideAt(hullVertices, config, z - OARPORT_TANGENT_STEP, rowlockY)
        const slope = (slopeA - slopeB) / (2 * OARPORT_TANGENT_STEP)
        flankYaw = Math.atan(clamp(slope, -OARPORT_TANGENT_LIMIT, OARPORT_TANGENT_LIMIT))
      }
      const ringYaw = side > 0 ? flankYaw : Math.PI - flankYaw

      stations.push({
        side,
        pivot: new Vector3(pivotX, rowlockY, z),
        flankX,
        ringYaw,
        stagger,
        oarLength,
      })
    }
  }

  return stations
}

/** Bow-spray emission lift above the local waterline, metres. */
export const SPRAY_EMIT_LIFT = 0.08

/**
 * Ship-local bow spray anchor. The stem sits 3% inboard of the authored bow tip, which lands on
 * the wake's 0.485 L mark for every preset and follows a tuned hull's real stem. Y is the lift
 * above the waterline only; the effect layer raises it to the local swell.
 */
export function bowSprayAnchor(
  config: ShipConfig,
  hullVertices?: ArrayLike<number> | null,
): Vector3 {
  const length = Math.max(1, config.hull_length)
  const transform = hullTransform(config)
  let stemZ = -0.5 * length

  if (hullVertices != null && hullVertices.length >= 3) {
    const count = Math.floor(hullVertices.length / 3)
    let minZ = Number.POSITIVE_INFINITY
    for (let i = 0; i < count; i++) {
      const z = (hullVertices[i * 3 + 2] ?? 0) * transform.sz
      if (z < minZ) minZ = z
    }
    if (Number.isFinite(minZ)) stemZ = minZ
  }

  const z = clamp(stemZ * 0.97, -0.5 * length, -0.4 * length)
  return new Vector3(0, SPRAY_EMIT_LIFT, z)
}
