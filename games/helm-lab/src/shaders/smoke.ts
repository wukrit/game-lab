// Stylized black-powder cannon smoke for Helm Lab: one shared procedural smoke atlas plus two
// branch-free TSL billboard materials (layered cel smoke + an additive muzzle-flash card).
//
// Why this file exists (docs/GOTCHAS.md):
//   * The smoke atlas is a module-scope singleton OUTSIDE `ResourceScope`: it is baked once, never
//     disposed and reused by every material instance, so a 3x reset keeps the texture count flat.
//   * Every mood colour is a `uniform(...)`, so `setStorm()` re-tints a live plume with zero shader
//     recompilation (r187 keys programs by generated source text).
//   * The whole fragment graph is branch-free: no `fwidth`/`dFdx`/`dFdy`, no `If`, no `discard`,
//     no TSL global `time`. That keeps it legal on native WebGPU (iOS Safari) and on SwiftShader's
//     GLSL fallback (`?forceWebGL=1`).
//   * Reverse-edged `smoothstep` is never emitted (WGSL leaves it undefined): every falling ramp is
//     written as `1 - smoothstep(lo, hi, x)` with ordered edges.
//
// The billboards read three per-instance attributes and replace `instanceMatrix` outright:
//   `aPos`   vec3 — world-space puff centre
//   `aPuff`  vec4 — (sizeX m, sizeY m, rotation rad, age 0..1)
//   `aSeed`  vec4 — (seed 0..1, warmth 0..1, opacity 0..1, dark 0..1)
// Because `positionNode` replaces the instance transform, dead puffs must be collapsed to a zero
// size by the pool (a hidden `instanceMatrix` would do nothing).

import { createRng, type ResourceScope, type Rng } from '@lab/core'
import {
  attribute,
  cameraWorldMatrix,
  clamp,
  dot,
  exp,
  float,
  length,
  max,
  mix,
  positionGeometry,
  positionView,
  rotateUV,
  smoothstep,
  texture,
  uniform,
  uv,
  vec2,
  vec4,
} from 'three/tsl'
import {
  AdditiveBlending,
  DataTexture,
  DoubleSide,
  LinearFilter,
  MeshBasicNodeMaterial,
  NoColorSpace,
  type Node,
  RepeatWrapping,
  RGBAFormat,
  UnsignedByteType,
  Vector3,
} from 'three/webgpu'
import { FOG_DENSITY, linearColor, SUN_DIR } from './fog.ts'

/** A TSL scalar node. */
type FloatNode = Node<'float'>
/** A TSL 2-vector node. */
type Vec2Node = Node<'vec2'>
/** A TSL RGB node. */
type Vec3Node = Node<'vec3'>

/** Smoke atlas resolution: one square tile, so UV rotation never distorts the lobes. */
const SMOKE_SIZE = 256
/** Stable seed for the bake: the atlas is byte-identical on every load and every reset. */
const SMOKE_SEED = 0x534d4b31

// --- Tileable value-noise bake -----------------------------------------------------------------

/** One periodic value-noise lattice: `size * size` signed samples with a zero mean. */
interface NoiseTable {
  readonly size: number
  readonly values: Float32Array
}

/**
 * Build one tileable lattice. Samples are centred on zero so every octave contributes no DC bias
 * and the gain step cannot drag the fbm mean off 0.5.
 */
function buildNoiseTable(rng: Rng, size: number): NoiseTable {
  const count = size * size
  const values = new Float32Array(count)
  let mean = 0
  for (let i = 0; i < count; i++) {
    const value = rng.next()
    values[i] = value
    mean += value
  }
  mean /= count
  for (let i = 0; i < count; i++) {
    const value = values[i]
    if (value !== undefined) values[i] = value - mean
  }
  return { size, values }
}

/** Quintic fade: zero first and second derivative at the lattice lines, so no visible creases. */
function fade(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10)
}

/**
 * Sample a square lattice at tile-local `(u, v)` in `[0, 1)`. Lattice indices wrap with a true
 * modulo, so `u = 0` and `u = 1` return exactly the same value and the tile has no seam.
 */
function sampleNoise(table: NoiseTable, u: number, v: number): number {
  const { size, values } = table
  const x = u * size
  const y = v * size
  const xFloor = Math.floor(x)
  const yFloor = Math.floor(y)
  const tx = fade(x - xFloor)
  const ty = fade(y - yFloor)
  const x0 = ((xFloor % size) + size) % size
  const y0 = ((yFloor % size) + size) % size
  const x1 = (x0 + 1) % size
  const y1 = (y0 + 1) % size
  const a = values[y0 * size + x0] ?? 0
  const b = values[y0 * size + x1] ?? 0
  const c = values[y1 * size + x0] ?? 0
  const d = values[y1 * size + x1] ?? 0
  const top = a + (b - a) * tx
  const bottom = c + (d - c) * tx
  return top + (bottom - top) * ty
}

/** Weighted sum of several tileable lattices sampled at the same `(u, v)`. */
function sampleFbm(
  tables: readonly NoiseTable[],
  weights: readonly number[],
  u: number,
  v: number,
): number {
  let sum = 0
  for (let i = 0; i < tables.length; i++) {
    const table = tables[i]
    const weight = weights[i]
    if (table === undefined || weight === undefined) continue
    sum += weight * sampleNoise(table, u, v)
  }
  return sum
}

/** Rescale a field in place to `mean`/`sd`, so contrast stays put across palette tweaks. */
function normalizeField(field: Float32Array, mean: number, sd: number): void {
  let sum = 0
  let sumSq = 0
  for (let i = 0; i < field.length; i++) {
    const value = field[i] ?? 0
    sum += value
    sumSq += value * value
  }
  const count = field.length
  const currentMean = sum / count
  const currentSd = Math.sqrt(Math.max(sumSq / count - currentMean * currentMean, 1e-9))
  const scale = sd / currentSd
  for (let i = 0; i < count; i++) {
    field[i] = mean + ((field[i] ?? 0) - currentMean) * scale
  }
}

/** Clamp to `[0, 1]` and apply the smooth Hermite curve, the CPU twin of TSL `smoothstep`. */
function saturateSmooth(value: number): number {
  const t = Math.min(Math.max(value, 0), 1)
  return t * t * (3 - 2 * t)
}

/**
 * Bake the shared smoke atlas:
 *   * `R` — low-frequency fBM (lattices 3/6/12, weights 0.74/0.20/0.06), normalized and gained:
 *     cauliflower silhouette lobes plus the wavy cel terminator.
 *   * `G` — mid-frequency fBM (6/12/24, weights 0.60/0.28/0.12): late-life wispy erosion.
 *   * `B` — fine fBM (12/24/48, weights 0.60/0.28/0.12): subtle painterly edge grain.
 *   * `A` — 255, so every sample is opaque and the shader owns the silhouette alpha.
 */
function buildSmokeTextureData(): Uint8Array {
  const width = SMOKE_SIZE
  const height = SMOKE_SIZE
  const count = width * height
  const rng = createRng(SMOKE_SEED)

  const lobeTables = [buildNoiseTable(rng, 3), buildNoiseTable(rng, 6), buildNoiseTable(rng, 12)]
  const lobeWeights = [0.74, 0.2, 0.06]
  const wispTables = [buildNoiseTable(rng, 6), buildNoiseTable(rng, 12), buildNoiseTable(rng, 24)]
  const wispWeights = [0.6, 0.28, 0.12]
  const grainTables = [buildNoiseTable(rng, 12), buildNoiseTable(rng, 24), buildNoiseTable(rng, 48)]
  const grainWeights = [0.6, 0.28, 0.12]

  const lobe = new Float32Array(count)
  const wisp = new Float32Array(count)
  const grain = new Float32Array(count)
  for (let y = 0; y < height; y++) {
    const v = (y + 0.5) / height
    for (let x = 0; x < width; x++) {
      const u = (x + 0.5) / width
      const index = y * width + x
      lobe[index] = sampleFbm(lobeTables, lobeWeights, u, v)
      wisp[index] = sampleFbm(wispTables, wispWeights, u, v)
      grain[index] = sampleFbm(grainTables, grainWeights, u, v)
    }
  }

  // Lobes: centred fbm, 1.35x gain around 0.5 and a soft knee, so both plump cores and deep
  // crevices survive. This channel drives the silhouette radius and the terminator warp.
  normalizeField(lobe, 0.5, 0.16)
  for (let i = 0; i < count; i++) {
    lobe[i] = saturateSmooth(((lobe[i] ?? 0) - 0.5) * 1.35 + 0.5)
  }

  // Wisp: mid-band contrast, only slightly gained, so erosion eats thin lace rather than holes.
  normalizeField(wisp, 0.5, 0.16)
  for (let i = 0; i < count; i++) {
    wisp[i] = saturateSmooth(0.5 + ((wisp[i] ?? 0) - 0.5) * 1.05)
  }

  // Grain: fine painterly tooth for the painted cel edge.
  normalizeField(grain, 0.5, 0.18)
  for (let i = 0; i < count; i++) {
    grain[i] = saturateSmooth(0.5 + ((grain[i] ?? 0) - 0.5) * 1.15)
  }

  const data = new Uint8Array(count * 4)
  for (let i = 0; i < count; i++) {
    const offset = i * 4
    data[offset] = Math.round(Math.min(Math.max(lobe[i] ?? 0, 0), 1) * 255)
    data[offset + 1] = Math.round(Math.min(Math.max(wisp[i] ?? 0, 0), 1) * 255)
    data[offset + 2] = Math.round(Math.min(Math.max(grain[i] ?? 0, 0), 1) * 255)
    data[offset + 3] = 255
  }
  return data
}

/** The one shared smoke atlas. Module scope on purpose: never tracked, never disposed. */
let SMOKE_MAP: DataTexture | null = null

/**
 * The shared 256x256 RGBA8 smoke atlas (`R` lobes, `G` wisp, `B` grain, `A` opaque).
 *
 * Cached for the lifetime of the page (docs/GOTCHAS.md:25): every smoke material samples the same
 * texture, so resets neither rebuild nor dispose it and the texture count stays flat.
 */
export function getSmokeMap(): DataTexture {
  if (SMOKE_MAP !== null) return SMOKE_MAP
  const map = new DataTexture(
    buildSmokeTextureData(),
    SMOKE_SIZE,
    SMOKE_SIZE,
    RGBAFormat,
    UnsignedByteType,
  )
  map.name = 'helm-lab-smoke-map'
  map.wrapS = RepeatWrapping
  map.wrapT = RepeatWrapping
  map.magFilter = LinearFilter
  map.minFilter = LinearFilter
  map.generateMipmaps = false
  map.colorSpace = NoColorSpace
  map.needsUpdate = true
  SMOKE_MAP = map
  return map
}

// --- Palette ----------------------------------------------------------------------------------

/** Linear-sRGB pair `[calm, squall]`; `setStorm` lerps between them without allocating. */
function palettePair(calm: number, squall: number): readonly [Vector3, Vector3] {
  return [linearColor(calm), linearColor(squall)]
}

// Cannon smoke reads as a warm parchment cloud in the trade wind and as a cold slate squall in
// heavy weather, tracking the sky's own cloud stops (sky.ts CLOUD_LIT / CLOUD_SHADE / CLOUD_RIM).
const SHADE_DEEP = palettePair(0x5c6f82, 0x36434f)
const SHADE = palettePair(0x93a5b3, 0x556672)
const LIT = palettePair(0xefe2cb, 0x97a8b4)
const CREAM = palettePair(0xfff7e6, 0xc3cfd6)
const DARK_SHADE = palettePair(0x3a352f, 0x2b2926)
const DARK_LIT = palettePair(0x8a6a47, 0x6b5a49)
const WARM = palettePair(0xff9a3c, 0xff8630)

/** Flash cooling ramp: white-hot core -> bright gold -> warm orange. */
const FLASH_HOT = linearColor(0xfffdf4)
const FLASH_GOLD = linearColor(0xffd58a)
const FLASH_ORANGE = linearColor(0xff8c30)

/** The handle a caller keeps: the material plus its allocation-free storm re-tint. */
export interface CannonSmokeMaterial {
  readonly material: MeshBasicNodeMaterial
  /** Re-tint calm <-> squall in place; no shader recompile, no allocation. */
  setStorm(storm: number): void
}

/**
 * Build the stylized instanced billboard smoke material.
 *
 * The caller supplies an `InstancedMesh` over `PlaneGeometry(1, 1)` whose geometry carries `aPos`,
 * `aPuff` and `aSeed` as `InstancedBufferAttribute`s (see `world/cannon-fx.ts`). The quad is built
 * in world space from the camera basis, so the mesh itself stays at identity.
 */
export function createCannonSmokeMaterial(scope: ResourceScope): CannonSmokeMaterial {
  const aPos = attribute('aPos', 'vec3')
  const aPuff = attribute('aPuff', 'vec4')
  const aSeed = attribute('aSeed', 'vec4')

  const seed = aSeed.x
  const warmth = aSeed.y
  const opacity = aSeed.z
  const dark = aSeed.w
  const age = aPuff.w

  const uSunDir = uniform(new Vector3(SUN_DIR[0], SUN_DIR[1], SUN_DIR[2]))
  const uShadeDeep = uniform(SHADE_DEEP[0].clone())
  const uShade = uniform(SHADE[0].clone())
  const uLit = uniform(LIT[0].clone())
  const uCream = uniform(CREAM[0].clone())
  const uDarkShade = uniform(DARK_SHADE[0].clone())
  const uDarkLit = uniform(DARK_LIT[0].clone())
  const uWarm = uniform(WARM[0].clone())

  // Camera basis from the world matrix (NEVER cameraViewMatrix: this graph builds world space).
  // The X/Y columns of `cameraWorldMatrix` are the camera's right/up axes in world space.
  const camRight: Vec3Node = cameraWorldMatrix.mul(vec4(1, 0, 0, 0)).xyz.normalize()
  const camUp: Vec3Node = cameraWorldMatrix.mul(vec4(0, 1, 0, 0)).xyz.normalize()

  // World-space billboard quad. `positionGeometry` spans [-0.5, 0.5] on both axes, so aPuff.xy is
  // the full width/height of the puff in metres.
  const positionNode: Vec3Node = aPos
    .add(camRight.mul(positionGeometry.x.mul(aPuff.x)))
    .add(camUp.mul(positionGeometry.y.mul(aPuff.y)))

  // Two atlas taps: the low-frequency lobe field and the mid/fine detail field. Rotating the UV
  // per instance hides the square tile and keeps each puff's silhouette unique.
  const centeredUv: Vec2Node = uv()
  const uvR = rotateUV(centeredUv, aPuff.z.add(seed.mul(6.283185)), vec2(0.5))
  const t0 = texture(getSmokeMap(), uvR.mul(0.62).add(vec2(seed.mul(3.1), seed.mul(5.7))))
  const t1 = texture(getSmokeMap(), uvR.mul(1.7).add(vec2(0.31, 0.67)))

  // --- Cauliflower silhouette --------------------------------------------------------------
  // Radius is pushed around by the low-frequency lobes and clamped to 0.92, so the falloff ends
  // well inside the quad's half diagonal (1.414): the lattice can never touch a quad corner.
  const centered: Vec2Node = centeredUv.sub(vec2(0.5)).mul(2)
  const r = length(centered)
  const lobeWarp: FloatNode = t0.r.sub(0.5).mul(0.86).add(t1.b.sub(0.5).mul(0.24))
  const radius = clamp(lobeWarp.add(0.7), 0.24, 0.92)
  const silhouette = float(1).sub(smoothstep(radius.sub(0.15), radius.add(0.035), r))

  // Painterly edge tooth: fine grain gently thins the rim instead of a clean vector edge.
  const detail = mix(float(0.88), float(1), smoothstep(0.22, 0.58, t1.b))

  // Late-life erosion: past age 0.33 the wispy channel laces the cloud apart, never fully.
  const erodeMask = smoothstep(0.3, 0.64, t0.g)
  const erodeAmount = smoothstep(0.33, 1.0, age).mul(0.94)
  const erode = mix(float(1), erodeMask, erodeAmount)

  // Smooth birth (age 0 -> 0.08) and death (0.72 -> 1.0) fades.
  const fadeIn = smoothstep(0.0, 0.08, age)
  const fadeOut = float(1).sub(smoothstep(0.72, 1.0, age))

  // --- 3-tone painted cel lighting ----------------------------------------------------------
  // Project the shared sun direction onto the billboard basis, then normalize: the terminator is
  // anchored to the real sun azimuth in screen space at every camera angle.
  const sunRight = dot(uSunDir, camRight)
  const sunUp = dot(uSunDir, camUp)
  const sunLength = max(length(vec2(sunRight, sunUp)), 0.0001)
  const sunDir2: Vec2Node = vec2(sunRight.div(sunLength), sunUp.div(sunLength))
  const facing = dot(centered, sunDir2)
  // Wavy cel terminator: lobes + grain push the light/dark boundary around like wet paint.
  const termWarp = t0.r.sub(0.5).mul(0.62).add(t1.b.sub(0.5).mul(0.26))
  const term = smoothstep(-0.06, 0.5, facing.add(termWarp))

  const shadeT = smoothstep(0.04, 0.32, term)
  const litT = smoothstep(0.3, 0.62, term)
  const creamT = smoothstep(0.64, 0.92, term)

  let tinted: Vec3Node = mix(uShadeDeep, uShade, shadeT)
  tinted = mix(tinted, uLit, litT)
  tinted = mix(tinted, uCream, creamT)

  // The same soft, cream rim as the horizon clouds. Wisps catch light on the sun side
  // and thin to blue in the shadow, keeping older overlapping billows translucent.
  const rim = smoothstep(0.64, 0.99, r.div(radius)).mul(smoothstep(-0.15, 0.45, facing))
  tinted = mix(tinted, uCream, rim.mul(0.54))
  // Dark umber/charcoal variant for destruction fire smoke and sand/stone impact dust.
  const darkTone: Vec3Node = mix(uDarkShade, uDarkLit, litT)
  tinted = mix(tinted, darkTone, dark)

  // Early-life muzzle core: a warm orange-gold glow that hugs the barrel-mouth centre.
  const warmCore = float(1)
    .sub(smoothstep(0.0, 0.28, age))
    .mul(float(1).sub(smoothstep(0.1, 0.66, r)))
    .mul(warmth)
  const color: Vec3Node = tinted.add(uWarm.mul(warmCore))

  // --- Alpha & fog --------------------------------------------------------------------------
  const fogTransmit = exp(positionView.z.negate().max(0).mul(-FOG_DENSITY))
  const alpha = clamp(
    silhouette.mul(detail).mul(erode).mul(fadeIn).mul(fadeOut).mul(opacity).mul(fogTransmit),
    0,
    0.95,
  )

  const material = new MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    premultipliedAlpha: true,
    fog: false,
    side: DoubleSide,
  })
  material.name = 'HelmCannonSmoke'
  // `premultipliedAlpha` makes NodeMaterial multiply rgb by alpha in `setupOutput`, so the emitted
  // fragment is exactly the premultiplied `vec4(tinted * alpha, alpha)` the blend factors expect.
  material.colorNode = vec4(color, alpha)
  material.positionNode = positionNode

  // Re-tint in place. Every value is a uniform, so no program is rebuilt.
  const setStorm = (storm: number): void => {
    const s = Math.min(Math.max(Number.isFinite(storm) ? storm : 0, 0), 1)
    uShadeDeep.value.lerpVectors(SHADE_DEEP[0], SHADE_DEEP[1], s)
    uShade.value.lerpVectors(SHADE[0], SHADE[1], s)
    uLit.value.lerpVectors(LIT[0], LIT[1], s)
    uCream.value.lerpVectors(CREAM[0], CREAM[1], s)
    uDarkShade.value.lerpVectors(DARK_SHADE[0], DARK_SHADE[1], s)
    uDarkLit.value.lerpVectors(DARK_LIT[0], DARK_LIT[1], s)
    uWarm.value.lerpVectors(WARM[0], WARM[1], s)
  }
  setStorm(0)

  scope.trackMaterial(material)

  return { material, setStorm }
}

/** A soft additive muzzle-flash card: one material, tracked in the passed scope. */
export interface MuzzleFlashMaterial {
  readonly material: MeshBasicNodeMaterial
}

/**
 * Build the soft additive muzzle-flash billboard.
 *
 * Replaces the old six-sided `ConeGeometry` "traffic cone": a camera-facing card with a white-hot
 * core, a four-point star burst and a `(1 - t)^2` cooling ramp from #fffdf4 through #ffd58a to
 * #ff8c30. Geometry carries `aFlashPos` (vec3) and `aFlash` = (sizeX, sizeY, rotation, age01).
 */
export function createMuzzleFlashMaterial(scope: ResourceScope): MuzzleFlashMaterial {
  const aFlashPos = attribute('aFlashPos', 'vec3')
  const aFlash = attribute('aFlash', 'vec4')

  const uHot = uniform(FLASH_HOT.clone())
  const uGold = uniform(FLASH_GOLD.clone())
  const uOrange = uniform(FLASH_ORANGE.clone())

  const camRight: Vec3Node = cameraWorldMatrix.mul(vec4(1, 0, 0, 0)).xyz.normalize()
  const camUp: Vec3Node = cameraWorldMatrix.mul(vec4(0, 1, 0, 0)).xyz.normalize()

  const positionNode: Vec3Node = aFlashPos
    .add(camRight.mul(positionGeometry.x.mul(aFlash.x)))
    .add(camUp.mul(positionGeometry.y.mul(aFlash.y)))

  const uvR = rotateUV(uv(), aFlash.z, vec2(0.5))
  const centered: Vec2Node = uvR.sub(vec2(0.5)).mul(2)
  const r = length(centered)
  const t = clamp(aFlash.w, 0, 1)

  // Radial core plus a four-point star (two axis-aligned spikes and two diagonal ones).
  const core = float(1).sub(smoothstep(0.1, 1.0, r))
  const coreGlow = core.mul(core)
  const spikeH: FloatNode = float(1)
    .sub(smoothstep(0.06, 0.24, centered.y.abs()))
    .mul(float(1).sub(smoothstep(0.24, 1.0, centered.x.abs())))
  const spikeV: FloatNode = float(1)
    .sub(smoothstep(0.06, 0.24, centered.x.abs()))
    .mul(float(1).sub(smoothstep(0.24, 1.0, centered.y.abs())))
  const diagAlong = centered.x.add(centered.y).mul(Math.SQRT1_2)
  const diagAcross = centered.x.sub(centered.y).mul(Math.SQRT1_2)
  const spikeD1: FloatNode = float(1)
    .sub(smoothstep(0.06, 0.24, diagAcross.abs()))
    .mul(float(1).sub(smoothstep(0.2, 0.9, diagAlong.abs())))
  const spikeD2: FloatNode = float(1)
    .sub(smoothstep(0.06, 0.24, diagAlong.abs()))
    .mul(float(1).sub(smoothstep(0.2, 0.9, diagAcross.abs())))
  const spikes = spikeH.add(spikeV).mul(0.7).add(spikeD1.add(spikeD2).mul(0.35))
  const shape = clamp(coreGlow.mul(1.25).add(spikes.mul(0.55)), 0, 1.4)

  const heat = mix(uHot, uGold, smoothstep(0.0, 0.45, t))
  const color: Vec3Node = mix(heat, uOrange, smoothstep(0.35, 1.0, t))
  const fadeBase = float(1).sub(t)
  const fade = fadeBase.mul(fadeBase)
  const alpha = clamp(shape.mul(fade), 0, 1)

  const material = new MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    fog: false,
    side: DoubleSide,
  })
  material.name = 'HelmMuzzleFlash'
  material.colorNode = vec4(color, alpha)
  material.positionNode = positionNode

  scope.trackMaterial(material)

  return { material }
}
