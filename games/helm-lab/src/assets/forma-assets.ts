// Port of games/helm-lab/forma_assets.gd: the loader for the Forma-authored helm-lab models.
//
// Every `.glb` under `assets/forma` is a Forma scene whose MeshInstance nodes are named
// `<part>__<material>`. The runtime flattens each scene once, merges static parts by material
// so a ship with 80 authored details still costs one draw per material, and keeps the merged
// geometries in module-level caches shared by every ship build, ship swap and reset.
//
// Loading is asynchronous and explicit, because navigating the seven common scenes and the
// three (large, lazy) ship scenes at boot would waste boot time and memory:
//
//   await preloadCommonFormaAssets()            // fittings, fort, hulk, island_props, jetty,
//                                               // lighthouse, wreck — fetched in parallel
//   await loadShipFormaAssets(config.preset)    // only this preset's ship_<preset>.glb
//
// After those resolve, the synchronous getters below are safe. They throw a descriptive error
// when asked for an asset that has not loaded yet rather than returning a misleading empty map.
//
// ---------------------------------------------------------------------------------------------
// READ-ONLY CACHE CONTRACT
// ---------------------------------------------------------------------------------------------
// Every BufferGeometry returned by `getMergedGroups`, `getMergedFitting`, `getHullVertices` and
// `getIslandPropParts` is a permanent, cross-reset cache entry. Callers MUST NOT dispose these
// geometries in a per-reset `ResourceScope`, must not mutate their attributes/index, and must
// not call `geometry.dispose()` for any reason. Per-reset scopes should only track geometries
// (and materials) they build themselves, such as a merged island terrain mesh that bakes the
// island-prop parts. `disposeAllFormaCaches()` is the only owner-side release, intended for a
// full page/app teardown (or hot-reload) and never for an in-game reset.
// ---------------------------------------------------------------------------------------------

import { ResourceScope } from '@lab/core'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { BufferGeometry, Matrix4, Mesh, Object3D } from 'three/webgpu'
import fittingsUrl from '../../assets/forma/fittings.glb?url'
import fortUrl from '../../assets/forma/fort.glb?url'
import hulkUrl from '../../assets/forma/hulk.glb?url'
import islandPropsUrl from '../../assets/forma/island_props.glb?url'
import jettyUrl from '../../assets/forma/jetty.glb?url'
import lighthouseUrl from '../../assets/forma/lighthouse.glb?url'
import shipBrigantineUrl from '../../assets/forma/ship_brigantine.glb?url'
import shipGalleonUrl from '../../assets/forma/ship_galleon.glb?url'
import shipSloopUrl from '../../assets/forma/ship_sloop.glb?url'
import wreckUrl from '../../assets/forma/wreck.glb?url'
import type { ShipPresetId } from '../sim/types.ts'
import { dressFormaModel } from './woodwork.ts'

export type FormaShipPreset = ShipPresetId

export const COMMON_FORMA_ASSET_KEYS = [
  'fittings',
  'fort',
  'hulk',
  'island_props',
  'jetty',
  'lighthouse',
  'wreck',
] as const

export type FormaCommonAssetKey = (typeof COMMON_FORMA_ASSET_KEYS)[number]
export type FormaAssetKey = FormaCommonAssetKey | FormaShipPreset

/** One authored mesh, already baked into the asset's model space. */
export interface FormaPart {
  /** Authored node name, e.g. `hull__hull` or `wheel_rim__trim`. */
  readonly name: string
  /** Prefix before the first `__`. */
  readonly part: string
  /** Suffix after the first `__` (the cel material key), or '' for unnamed nodes. */
  readonly material: string
  /** Non-indexed copy carrying only `position` + `normal`; cache-owned, never dispose it. */
  readonly geometry: BufferGeometry
}

const FORMA_URLS: Record<FormaAssetKey, string> = {
  fittings: fittingsUrl,
  fort: fortUrl,
  hulk: hulkUrl,
  island_props: islandPropsUrl,
  jetty: jettyUrl,
  lighthouse: lighthouseUrl,
  wreck: wreckUrl,
  sloop: shipSloopUrl,
  brigantine: shipBrigantineUrl,
  galleon: shipGalleonUrl,
}

const gltfLoader = new GLTFLoader()

/** Flattened parts per authored scene; survives every reset and ship rebuild. */
const _partsCache = new Map<FormaAssetKey, readonly FormaPart[]>()
/** Merged material groups keyed by `<asset>|<prefix>`; survives every reset. */
const _mergeCache = new Map<string, Map<string, BufferGeometry>>()
/** Single-geometry fitting merges keyed by prefix (oars, yards, ...). */
const _fittingCache = new Map<string, BufferGeometry | null>()
/** Merged `hull__hull` positions keyed by ship preset. */
const _hullVertCache = new Map<FormaShipPreset, Float32Array>()
/** In-flight lazy ship loads, so asking for the same preset twice never fetches twice. */
const _shipLoadPromises = new Map<FormaShipPreset, Promise<readonly FormaPart[]>>()

/** Bumped by `disposeAllFormaCaches` so a load that finishes afterwards cannot refill a dead cache. */
let _cacheEpoch = 0
let _commonLoadPromise: Promise<void> | null = null
const EMPTY_HULL_VERTICES = new Float32Array(0)

export function materialOf(nodeName: string): string {
  const at = nodeName.indexOf('__')
  return at < 0 ? '' : nodeName.slice(at + 2)
}

export function partOf(nodeName: string): string {
  const at = nodeName.indexOf('__')
  return at < 0 ? nodeName : nodeName.slice(0, at)
}

export function isFormaShipPreset(value: string): value is FormaShipPreset {
  return value === 'sloop' || value === 'brigantine' || value === 'galleon'
}

export function isFormaAssetLoaded(assetKey: FormaAssetKey): boolean {
  return _partsCache.has(assetKey)
}

/**
 * Fetch and flatten the seven scenes every helm-lab build needs. Safe to call repeatedly:
 * concurrent calls share one promise and a completed preload resolves immediately.
 */
export function preloadCommonFormaAssets(): Promise<void> {
  if (_commonLoadPromise !== null) return _commonLoadPromise
  const epoch = _cacheEpoch
  const promise = Promise.all(
    COMMON_FORMA_ASSET_KEYS.map((key) => loadAssetParts(key, epoch)),
  ).then(() => undefined)
  _commonLoadPromise = promise
  // A failed load may be retried (offline asset, transient fetch error); do not memoise failure.
  void promise.catch(() => {
    if (_commonLoadPromise === promise) _commonLoadPromise = null
  })
  return promise
}

/**
 * Lazy-load one ship preset. Only the requested `ship_<preset>.glb` is ever fetched/parsed, and
 * a second request for the same preset joins the first in-flight promise.
 */
export function loadShipFormaAssets(preset: FormaShipPreset): Promise<readonly FormaPart[]> {
  const cached = _partsCache.get(preset)
  if (cached !== undefined) return Promise.resolve(cached)
  const pending = _shipLoadPromises.get(preset)
  if (pending !== undefined) return pending

  const epoch = _cacheEpoch
  const promise = loadAssetParts(preset, epoch)
  _shipLoadPromises.set(preset, promise)
  void promise.then(
    () => {
      if (_shipLoadPromises.get(preset) === promise) _shipLoadPromises.delete(preset)
    },
    () => {
      if (_shipLoadPromises.get(preset) === promise) _shipLoadPromises.delete(preset)
    },
  )
  return promise
}

/**
 * Walk a glTF scene and return one flattened part per Mesh. Each part's geometry is a clone
 * baked into the scene's model space (the accumulated world matrix, including any node
 * translation / rotation / scale), converted to non-indexed triangles and stripped down to
 * `position` + `normal`, so every geometry in a merge is compatible and `mergeGeometries` can
 * never reject the batch. Missing or malformed normals are recomputed.
 *
 * The source scene is left untouched; the caller owns and may dispose it afterwards.
 */
export function flattenGltfParts(root: Object3D): FormaPart[] {
  root.updateMatrixWorld(true)
  const parts: FormaPart[] = []
  root.traverse((node) => {
    const mesh = node as Mesh
    if (mesh.isMesh !== true) return
    const geometry = bakeGeometry(mesh.geometry, mesh.matrixWorld)
    if (geometry === null) return
    parts.push({
      name: mesh.name,
      part: partOf(mesh.name),
      material: materialOf(mesh.name),
      geometry,
    })
  })
  return parts
}

/**
 * All parts of an authored asset merged per material suffix. `prefixFilter` keeps only node
 * names that start with it (e.g. `'buoy_slalom_'`). The returned map and its geometries are
 * permanent cache entries: READ-ONLY — never dispose or mutate them (see the module header).
 * The asset must have finished loading (`preloadCommonFormaAssets` / `loadShipFormaAssets`).
 */
export function getMergedGroups(
  assetKey: FormaAssetKey,
  prefixFilter = '',
): Map<string, BufferGeometry> {
  const cacheKey = `${assetKey}|${prefixFilter}`
  const cached = _mergeCache.get(cacheKey)
  if (cached !== undefined) return cached

  const byMaterial = new Map<string, BufferGeometry[]>()
  for (const part of requireParts(assetKey)) {
    if (prefixFilter !== '' && !part.name.startsWith(prefixFilter)) continue
    const geometries = byMaterial.get(part.material)
    if (geometries === undefined) byMaterial.set(part.material, [part.geometry])
    else geometries.push(part.geometry)
  }

  const merged = new Map<string, BufferGeometry>()
  for (const [material, geometries] of byMaterial) {
    merged.set(material, mergePartGeometries(geometries, `${cacheKey}|${material}`))
  }
  _mergeCache.set(cacheKey, merged)
  return merged
}

/**
 * Every `fittings.glb` part whose node name starts with `prefix`, merged into one geometry
 * regardless of material (the oar loom, the yard spar, the wheel, buoys, oar-port rings...).
 * READ-ONLY cache entry. Returns null when no authored part matches.
 */
export function getMergedFitting(prefix: string): BufferGeometry | null {
  const cacheKey = `fitting|${prefix}`
  const cached = _fittingCache.get(cacheKey)
  if (cached !== undefined) return cached

  const geometries: BufferGeometry[] = []
  for (const part of requireParts('fittings')) {
    if (part.name.startsWith(prefix)) geometries.push(part.geometry)
  }
  if (geometries.length === 0) {
    _fittingCache.set(cacheKey, null)
    return null
  }
  const merged = mergePartGeometries(geometries, cacheKey)
  _fittingCache.set(cacheKey, merged)
  return merged
}

/**
 * The authored `hull__hull` loft positions, merged through the ship's authored transform and
 * flattened to a `Float32Array` of xyz triples. Used for runtime hull-surface queries such as
 * oar-port rings and bow-spray seats. READ-ONLY: never mutate the returned array.
 */
export function getHullVertices(preset: FormaShipPreset): Float32Array {
  const cached = _hullVertCache.get(preset)
  if (cached !== undefined) return cached

  const hull = getMergedGroups(preset, 'hull__hull').get('hull')
  if (hull === undefined) {
    _hullVertCache.set(preset, EMPTY_HULL_VERTICES)
    return EMPTY_HULL_VERTICES
  }
  const position = hull.getAttribute('position')
  if (position === undefined) {
    _hullVertCache.set(preset, EMPTY_HULL_VERTICES)
    return EMPTY_HULL_VERTICES
  }

  const vertices = new Float32Array(position.count * 3)
  for (let i = 0; i < position.count; i++) {
    const offset = i * 3
    vertices[offset] = position.getX(i)
    vertices[offset + 1] = position.getY(i)
    vertices[offset + 2] = position.getZ(i)
  }
  _hullVertCache.set(preset, vertices)
  return vertices
}

/**
 * Every authored island prop (`palm_trunk_a`, `boulder`, `outcrop_0`, `tuft_3`...), already
 * flattened into model space so `island-builder.ts` can bake copies straight into each island's
 * vertex-coloured mesh. READ-ONLY cache entries; do not dispose them.
 */
export function getIslandPropParts(): readonly FormaPart[] {
  return requireParts('island_props')
}

/**
 * Full teardown only: frees every flattened part, merged group, fitting merge and hull vertex
 * copy, and invalidates any load still in flight. Never call this from a reset while the scene
 * still uses these buffers — the normal reset path deliberately reuses them forever.
 */
export function disposeAllFormaCaches(): void {
  _cacheEpoch += 1
  _commonLoadPromise = null
  _shipLoadPromises.clear()

  for (const parts of _partsCache.values()) {
    for (const part of parts) part.geometry.dispose()
  }
  _partsCache.clear()

  for (const groups of _mergeCache.values()) {
    for (const geometry of groups.values()) geometry.dispose()
  }
  _mergeCache.clear()

  for (const geometry of _fittingCache.values()) geometry?.dispose()
  _fittingCache.clear()

  _hullVertCache.clear()
}

async function loadAssetParts(
  assetKey: FormaAssetKey,
  epoch: number,
): Promise<readonly FormaPart[]> {
  const cached = _partsCache.get(assetKey)
  if (cached !== undefined) return cached

  const gltf = await gltfLoader.loadAsync(FORMA_URLS[assetKey])
  // The flattened parts are clones; the source scene's GPU-free buffers/materials/textures are
  // released immediately by a throwaway scope.
  const scope = new ResourceScope()
  scope.trackObject(gltf.scene)
  let parts: FormaPart[]
  try {
    parts = flattenGltfParts(gltf.scene)
    dressFormaModel(assetKey, parts)
  } finally {
    scope.dispose()
  }

  if (epoch !== _cacheEpoch) {
    for (const part of parts) part.geometry.dispose()
    throw new Error(`forma-assets: cache was disposed while '${assetKey}' was loading`)
  }
  _partsCache.set(assetKey, parts)
  return parts
}

function requireParts(assetKey: FormaAssetKey): readonly FormaPart[] {
  const parts = _partsCache.get(assetKey)
  if (parts === undefined) {
    throw new Error(
      `forma-assets: '${assetKey}' is not loaded yet; await preloadCommonFormaAssets() or ` +
        `loadShipFormaAssets('${assetKey}') before reading it`,
    )
  }
  return parts
}

/**
 * Clone + bake one authored geometry. Non-indexed output, exactly two float attributes, no
 * morph targets and no groups: all of the conditions `mergeGeometries` insists on.
 */
function bakeGeometry(source: BufferGeometry, matrix: Matrix4): BufferGeometry | null {
  if (source.getAttribute('position') === undefined) return null
  const geometry = source.index === null ? source.clone() : source.toNonIndexed()
  geometry.applyMatrix4(matrix)

  // The cel look is procedural, so authored UVs, vertex colours and tangents are unused.
  // Dropping everything but position/normal is what keeps every merge compatible.
  for (const name of Object.keys(geometry.attributes)) {
    if (name !== 'position' && name !== 'normal') geometry.deleteAttribute(name)
  }
  geometry.morphAttributes = {}
  geometry.clearGroups()
  ensureNormals(geometry)
  return geometry
}

/** Normalise authored normals in place; recompute them when missing or the wrong length. */
function ensureNormals(geometry: BufferGeometry): void {
  const position = geometry.getAttribute('position')
  if (position === undefined) return
  const normal = geometry.getAttribute('normal')
  if (normal === undefined || normal.count !== position.count || normal.itemSize !== 3) {
    geometry.deleteAttribute('normal')
    geometry.computeVertexNormals()
    return
  }

  for (let i = 0; i < normal.count; i++) {
    const x = normal.getX(i)
    const y = normal.getY(i)
    const z = normal.getZ(i)
    const lengthSq = x * x + y * y + z * z
    if (lengthSq > 1e-12) {
      const inverse = 1 / Math.sqrt(lengthSq)
      normal.setXYZ(i, x * inverse, y * inverse, z * inverse)
    } else {
      normal.setXYZ(i, 0, 1, 0)
    }
  }
  normal.needsUpdate = true
}

function mergePartGeometries(geometries: BufferGeometry[], label: string): BufferGeometry {
  const merged = mergeGeometries(geometries, false) as BufferGeometry | null
  if (merged === null) {
    throw new Error(
      `forma-assets: mergeGeometries failed for '${label}' (${geometries.length} parts); ` +
        'a baked geometry was not non-indexed position+normal',
    )
  }
  return merged
}
