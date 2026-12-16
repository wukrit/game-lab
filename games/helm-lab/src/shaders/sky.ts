// Stylized procedural sky dome for Helm Lab: a two-segment clear-sky ramp, a painted sun disc
// with its halo and atmospheric veil, a warm/cool horizon glow, a cylindrical bank of billowing trade clouds,
// a high cloud ceiling and wisps driven by the shared noise atlas.
//
// Why this file exists (docs/GOTCHAS.md):
//   * Every mood/palette value is a `uniform(...)`. Baking colours or numbers into the TSL graph
//     would key a fresh shader program per material instance, and the sky is rebuilt on every
//     `reset()`.
//   * The cloud atlas is a module-scope singleton OUTSIDE `ResourceScope` (docs/GOTCHAS.md:25).
//     It is generated once, never disposed, and sampled by every sky material, so a 3x reset keeps
//     the texture count flat.
//   * No `fwidth()`/`dFdx()`/`dFdy()` and no `If`: the whole graph is branch-free, so it compiles
//     on native WebGPU and on SwiftShader's GLSL fallback (`?forceWebGL=1`) alike.
//   * No TSL global `time` node: cloud drift arrives from the CPU via `setClock()` fed by
//     `tickWorld.sim.elapsed`, so pausing the sim freezes the clouds exactly like the ocean.
//
// The atmosphere updates the sky, fog and sea with one linear horizon colour each frame.

import { createRng, type Rng } from '@lab/core'
import {
  atan,
  cameraPosition,
  clamp,
  cross,
  dot,
  float,
  max,
  mix,
  normalize,
  positionWorld,
  smoothstep,
  sqrt,
  step,
  texture,
  uniform,
  vec2,
  vec3,
} from 'three/tsl'
import {
  BackSide,
  DataTexture,
  LinearFilter,
  MeshBasicNodeMaterial,
  NoColorSpace,
  type Node,
  RepeatWrapping,
  RGBAFormat,
  UnsignedByteType,
  Vector2,
  Vector3,
} from 'three/webgpu'
import type { Atmosphere } from './atmosphere.ts'
import { FOG_COLOR_HEX, FOG_LIGHT_ENERGY, linearColor, SUN_DIR } from './fog.ts'

/** A TSL scalar node. */
type FloatNode = Node<'float'>
/** A TSL 2-vector node. */
type Vec2Node = Node<'vec2'>
/** A TSL RGB node. */
type Vec3Node = Node<'vec3'>
/** A scalar uniform: a float node whose `.value` the caller writes. */
export type FloatUniform = FloatNode & { value: number }
/** A 2-vector uniform. */
export type Vec2Uniform = Vec2Node & { value: Vector2 }
/** A 3-vector uniform. */
export type Vec3Uniform = Vec3Node & { value: Vector3 }

/** Cloud atlas resolution: dense enough that the planar projection stays crisp at grazing angles. */
const CLOUD_SIZE_X = 512
const CLOUD_SIZE_Y = 256
/** Stable seed for the bake: the atlas is byte-identical on every load and every reset. */
const CLOUD_SEED = 0x534b5931

/** Storm knees and weights: sea state 0.9..1.85 (0.62) and wind 10.5..15.5 m/s (0.38). */
const STORM_SEA_LOW = 0.9
const STORM_SEA_HIGH = 1.85
const STORM_SEA_WEIGHT = 0.62
const STORM_WIND_LOW = 10.5
const STORM_WIND_HIGH = 15.5
const STORM_WIND_WEIGHT = 0.38

/**
 * Storm factor 0 (calm, clear trade wind) .. 1 (grey squall) shared by the sky, the haze and the
 * cloud deck. Two soft knees — one on the sea state, one on the wind speed — so a heavy swell with
 * a light breeze still greys the horizon.
 */
export function skyStorm(seaState: number, windSpeedMs: number): number {
  const sea = smoothstepNumber(STORM_SEA_LOW, STORM_SEA_HIGH, seaState) * STORM_SEA_WEIGHT
  const wind = smoothstepNumber(STORM_WIND_LOW, STORM_WIND_HIGH, windSpeedMs) * STORM_WIND_WEIGHT
  return Math.min(Math.max(sea + wind, 0), 1)
}

/** CPU `smoothstep` with clamped ends, matching the TSL node for ordered edges. */
function smoothstepNumber(edge0: number, edge1: number, x: number): number {
  const t = Math.min(Math.max((x - edge0) / (edge1 - edge0), 0), 1)
  return t * t * (3 - 2 * t)
}

// --- Cloud atlas bake -------------------------------------------------------------------------

/** One periodic value-noise lattice: `sizeX * sizeY` signed samples with a zero mean. */
interface NoiseTable {
  readonly sizeX: number
  readonly sizeY: number
  readonly values: Float32Array
}

/**
 * Build one tileable lattice. Samples are centred on zero so every octave contributes no DC bias:
 * without that, an 8-value base lattice can drag the whole fbm mean off 0.5 and the calm cloud
 * coverage would drift away from its tuned value.
 */
function buildNoiseTable(rng: Rng, sizeX: number, sizeY: number): NoiseTable {
  const count = sizeX * sizeY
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
  return { sizeX, sizeY, values }
}

/** Quintic fade: zero first and second derivative at the lattice lines, so no visible creases. */
function fade(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10)
}

/**
 * Sample a lattice at tile-local `(u, v)` in `[0, 1)`. Lattice indices wrap with a true modulo, so
 * the field is periodic over the full atlas: `u = 0` and `u = 1` return exactly the same value and
 * the texture has no seam.
 */
function sampleNoise(table: NoiseTable, u: number, v: number): number {
  const { sizeX, sizeY, values } = table
  const x = u * sizeX
  const y = v * sizeY
  const xFloor = Math.floor(x)
  const yFloor = Math.floor(y)
  const tx = fade(x - xFloor)
  const ty = fade(y - yFloor)
  const x0 = ((xFloor % sizeX) + sizeX) % sizeX
  const y0 = ((yFloor % sizeY) + sizeY) % sizeY
  const x1 = (x0 + 1) % sizeX
  const y1 = (y0 + 1) % sizeY
  const a = values[y0 * sizeX + x0] ?? 0
  const b = values[y0 * sizeX + x1] ?? 0
  const c = values[y1 * sizeX + x0] ?? 0
  const d = values[y1 * sizeX + x1] ?? 0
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

/** Rescale a field in place to `mean`/`sd`, so coverage stays put across palette tweaks. */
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
 * Bake the shared cloud atlas:
 *   * `R` — cumulus coverage. Four square octaves of tileable value noise, rescaled to sd 0.10 and
 *     gained 2.4x around 0.5 so clear sky gaps and plump rounded cloud islands both survive.
 *   * `G` — cirrus. Two lattices with a much higher X frequency (stretched into long bands) and a
 *     softer contrast (sd ~0.12 after the 0.85 pull toward mid).
 *   * `B` — billow puff detail. Two high-frequency square octaves, used by the shader to pick the
 *     cel highlight band against the cool body shade.
 *   * `A` — 255, so the atlas samples as opaque RGBA.
 */
function buildCloudTextureData(): Uint8Array {
  const width = CLOUD_SIZE_X
  const height = CLOUD_SIZE_Y
  const count = width * height
  const rng = createRng(CLOUD_SEED)

  // Square lattices keep a cumulus cell round in world space (u spans world x, v spans world z,
  // and both axes carry the same `uCloudScale`). Only the texel density differs across the 2:1
  // atlas, which linear filtering hides.
  const cloudTables = [
    buildNoiseTable(rng, 4, 4),
    buildNoiseTable(rng, 8, 8),
    buildNoiseTable(rng, 16, 16),
    buildNoiseTable(rng, 32, 32),
  ]
  const cloudWeights = [0.5, 0.26, 0.15, 0.09]

  // Cirrus: high X frequency, low Y frequency -> long wispy bands stretched across the sky.
  const cirrusTables = [buildNoiseTable(rng, 24, 4), buildNoiseTable(rng, 48, 8)]
  const cirrusWeights = [0.65, 0.35]

  // Billow: fine square puffs that give the cel highlight its painted shape.
  const billowTables = [buildNoiseTable(rng, 16, 16), buildNoiseTable(rng, 32, 32)]
  const billowWeights = [0.62, 0.38]

  const cloud = new Float32Array(count)
  const cirrus = new Float32Array(count)
  const billow = new Float32Array(count)
  for (let y = 0; y < height; y++) {
    const v = (y + 0.5) / height
    for (let x = 0; x < width; x++) {
      const u = (x + 0.5) / width
      const index = y * width + x
      cloud[index] = sampleFbm(cloudTables, cloudWeights, u, v)
      cirrus[index] = sampleFbm(cirrusTables, cirrusWeights, u, v)
      billow[index] = sampleFbm(billowTables, billowWeights, u, v)
    }
  }

  // Cloud coverage: centred fbm, 2.4x contrast, then the smoothstep knee that turns the mid band
  // into crisp island edges while leaving flat tops and empty sky.
  normalizeField(cloud, 0.5, 0.1)
  for (let i = 0; i < count; i++) {
    cloud[i] = saturateSmooth(((cloud[i] ?? 0) - 0.5) * 2.4 + 0.5)
  }

  // Cirrus: softer, lower-contrast streaks.
  normalizeField(cirrus, 0.5, 0.14)
  for (let i = 0; i < count; i++) {
    cirrus[i] = 0.5 + ((cirrus[i] ?? 0) - 0.5) * 0.85
  }

  // Billow: broad full-range puff detail for the three-band cel shading.
  normalizeField(billow, 0.5, 0.2)
  for (let i = 0; i < count; i++) {
    billow[i] = saturateSmooth(billow[i] ?? 0)
  }

  const data = new Uint8Array(count * 4)
  for (let i = 0; i < count; i++) {
    const offset = i * 4
    data[offset] = Math.round(Math.min(Math.max(cloud[i] ?? 0, 0), 1) * 255)
    data[offset + 1] = Math.round(Math.min(Math.max(cirrus[i] ?? 0, 0), 1) * 255)
    data[offset + 2] = Math.round(Math.min(Math.max(billow[i] ?? 0, 0), 1) * 255)
    data[offset + 3] = 255
  }
  return data
}

/** The one shared cloud atlas. Module scope on purpose: never tracked, never disposed. */
let CLOUD_MAP: DataTexture | null = null

/**
 * The shared 512x256 RGBA8 cloud atlas (`R` cumulus, `G` cirrus, `B` billow, `A` opaque).
 *
 * Cached for the lifetime of the page (docs/GOTCHAS.md:25): every sky material samples the same
 * texture, so resets neither rebuild nor dispose it and the texture count stays flat.
 */
export function getCloudMap(): DataTexture {
  if (CLOUD_MAP !== null) return CLOUD_MAP
  const map = new DataTexture(
    buildCloudTextureData(),
    CLOUD_SIZE_X,
    CLOUD_SIZE_Y,
    RGBAFormat,
    UnsignedByteType,
  )
  map.name = 'helm-lab-cloud-map'
  map.wrapS = RepeatWrapping
  map.wrapT = RepeatWrapping
  map.magFilter = LinearFilter
  map.minFilter = LinearFilter
  map.generateMipmaps = false
  map.colorSpace = NoColorSpace
  map.needsUpdate = true
  CLOUD_MAP = map
  return map
}

// --- Palette ----------------------------------------------------------------------------------

/** Linear-sRGB pair `[calm, squall]`; `setStorm` lerps between them without allocating. */
function palettePair(calm: number, squall: number): readonly [Vector3, Vector3] {
  return [linearColor(calm), linearColor(squall)]
}

// The sky gradient. Calm zenith matches the ocean's reflection zenith (#2e70b8) exactly.
const ZENITH = palettePair(0x0f4fb3, 0x172d4a)
const MID = palettePair(0x2197e4, 0x396581)
// The horizon never moves: it is the ocean's own fog-light stop, bit for bit.
const HORIZON = linearColor(FOG_COLOR_HEX).multiplyScalar(FOG_LIGHT_ENERGY)
const HAZE_WARM = palettePair(0xffe2b5, 0xc8b8a4)
const HAZE_COOL = palettePair(0x7ec8e3, 0x5c798c)
const SUN_TINT = palettePair(0xfff1d4, 0xffe0b0)
const CLOUD_LIT = palettePair(0xfffdf2, 0xaec8d9)
const CLOUD_SHADE = palettePair(0x83abda, 0x344968)
const CLOUD_RIM = palettePair(0xfff2d2, 0xffd6a0)

/** Normalised horizontal sun direction, the target of the warm horizon glow. */
const SUN_FLAT = new Vector2(SUN_DIR[0], SUN_DIR[2]).normalize()

/** Cloud drift in cloud-atlas UV per second, calm plus the extra carried by full storm. */
const CLOUD_DRIFT_CALM = 0.009
const CLOUD_DRIFT_STORM = 0.011
/** Cirrus rides higher and faster, so it visibly shears past the cumulus deck. */
const WISP_DRIFT_CALM = 0.016
const WISP_DRIFT_STORM = 0.015

/** Wrap any signed drift into `[0, 1)` without ever growing the float magnitude. */
function wrap01(value: number): number {
  return ((value % 1) + 1) % 1
}

export interface SkyMaterialOptions {
  /** Storm factor 0..1; defaults to calm. */
  storm?: number
  /** Compass bearing the wind blows *toward* (scene convention: 0 = north / -Z). */
  windToDeg?: number
}

/** Every mood uniform of a sky material, exposed for tests and live tuning. */
export interface SkyUniforms {
  /** Independent directions to the two discs, including below the horizon. */
  uSunDir: Vec3Uniform
  uMoonDir: Vec3Uniform
  /** Moon-local light vector, with +Z facing the viewer. */
  uLunarLight: Vec3Uniform
  /** Projected key light scaled by its strength for cloud rims and haze. */
  uSunFlat: Vec2Uniform
  /** Clear-sky zenith. */
  uZenith: Vec3Uniform
  /** Mid-sky band between horizon and zenith. */
  uMid: Vec3Uniform
  /** Horizon stop; always the ocean's exact fog-light colour. */
  uHorizon: Vec3Uniform
  /** Below-horizon sea haze (a darkened horizon stop). */
  uSeaHaze: Vec3Uniform
  /** Warm sunward horizon tint. */
  uHazeWarm: Vec3Uniform
  /** Cool anti-solar horizon tint. */
  uHazeCool: Vec3Uniform
  /** Solar disc/halo tint. */
  uSunTint: Vec3Uniform
  /** Solar disc strength (1 calm, 0.18 squall). */
  uSunDisc: FloatUniform
  /** Horizon glow strength (1 calm, 1.35 squall). */
  uHazeGlow: FloatUniform
  /** Planar cloud projection scale. */
  uCloudScale: FloatUniform
  /** Horizontal phase of the low cloud bank, also seen in the water. */
  uBankWind: Vec2Uniform
  /** Wrapped cumulus UV drift. */
  uCloudOffset: Vec2Uniform
  /** Wrapped cirrus UV drift. */
  uWispOffset: Vec2Uniform
  /** Cloud coverage 0..1 (0.44 calm, 0.86 squall). */
  uCloudCover: FloatUniform
  /** Painted sunlit cloud body. */
  uCloudLit: Vec3Uniform
  /** Cool cloud underside. */
  uCloudShade: Vec3Uniform
  /** Golden sunward cloud rim. */
  uCloudRim: Vec3Uniform
  /** Cirrus opacity. */
  uWispy: FloatUniform
}

/** A live sky material and its mood controls. */
export interface SkyHandle {
  readonly material: MeshBasicNodeMaterial
  readonly uniforms: SkyUniforms
  /** Re-tint every calming/storming uniform. Cheap, allocation-free, safe every frame. */
  setStorm(storm: number): void
  /** Advance the cloud clocks from the sim's own wrapped elapsed time. */
  setClock(elapsed: number, windToDeg: number, storm: number): void
  /** Free the material (never the shared `CLOUD_MAP`). */
  dispose(): void
}

/**
 * Build one sky-dome material. Opaque, `BackSide`, no depth write and no fog (the dome is the
 * horizon the fog fades into). The returned handle owns the material only.
 */
export function createSkyMaterial(
  bank: DataTexture,
  air: Atmosphere,
  chart: DataTexture,
  options: SkyMaterialOptions = {},
): SkyHandle {
  const initialStorm = Math.min(Math.max(options.storm ?? 0, 0), 1)

  const uSunDir = uniform(new Vector3(SUN_DIR[0], SUN_DIR[1], SUN_DIR[2]))
  const uMoonDir = uniform(new Vector3(0, 0, -1))
  const uLunarLight = uniform(new Vector3(0, 0, 1))
  const uSunFlat = uniform(SUN_FLAT.clone())
  const uZenith = uniform(ZENITH[0].clone())
  const uMid = uniform(MID[0].clone())
  const uHorizon = uniform(HORIZON.clone())
  const uSeaHaze = uniform(HORIZON.clone().multiplyScalar(0.88))
  const uHazeWarm = uniform(HAZE_WARM[0].clone())
  const uHazeCool = uniform(HAZE_COOL[0].clone())
  const uSunTint = uniform(SUN_TINT[0].clone())
  const uSunDisc = uniform(1)
  const uHazeGlow = uniform(1)
  const uBankWind = uniform(new Vector2())
  const uCloudScale = uniform(0.16)
  const uCloudOffset = uniform(new Vector2(0, 0))
  const uWispOffset = uniform(new Vector2(0, 0))
  const uCloudCover = uniform(0.44)
  const uCloudLit = uniform(CLOUD_LIT[0].clone())
  const uCloudShade = uniform(CLOUD_SHADE[0].clone())
  const uCloudRim = uniform(CLOUD_RIM[0].clone())
  const uWispy = uniform(0.38)

  // --- Sky ramp ---------------------------------------------------------------------------
  // The dome is centred on the camera, so fragment world position minus camera position is the
  // exact view ray. `up` clamps the below-horizon half to 0 so the ramp never inverts.
  const dir: Vec3Node = normalize(positionWorld.sub(cameraPosition))
  const up = clamp(dir.y, 0, 1)

  const horizonToMid = smoothstep(0.0, 0.19, up)
  const midToZenith = smoothstep(0.1, 0.49, up)
  const skyColor = mix(mix(uHorizon, uMid, horizonToMid), uZenith, midToZenith)

  // Below the waterline the dome holds `uHorizon` exactly at dir.y = 0 and darkens smoothly into
  // the sea haze. `smoothstep(0, 0.10, -dir.y)` is the reversed-edge fade written with ordered
  // edges, which keeps the WGSL/GLSL builtin inside its defined domain.
  const seaFade = smoothstep(0.0, 0.1, dir.y.negate())
  const belowHorizon = mix(uHorizon, uSeaHaze, seaFade)
  // `step(edge, x)` is 1 above the waterline; mix selects the sky there and the sea haze below.
  const base: Vec3Node = mix(belowHorizon, skyColor, step(0.0, dir.y))

  // --- Sun ---------------------------------------------------------------------------------
  // Masks the whole solar block off below the waterline so no disc/halo leaks onto the sea haze.
  const horizonMask = smoothstep(-0.02, 0.02, dir.y)
  const sunDot = dot(dir, uSunDir)

  // ~2.1 deg core with a soft 3.4 deg edge (cosines of those angles).
  const disc = smoothstep(0.99824, 0.99933, sunDot).mul(uSunDisc)
  // ~17 deg halo, saturating by ~8 deg.
  const halo = smoothstep(0.9563, 0.99027, sunDot)
  // ~53 deg atmospheric veil.
  const veil = smoothstep(0.6018, 0.98, sunDot)
  const solar = disc.mul(2.2).add(halo.mul(0.3)).add(veil.mul(0.08)).mul(horizonMask)
  const withSun = base.add(uSunTint.mul(solar).mul(air.night.oneMinus()))

  // Project onto the moon's tangent plane so the surface markings travel
  // with the disc. Lighting the visible hemisphere gives the curved boundary
  // of a crescent, quarter or gibbous moon without phase-specific textures.
  const moonDot = dot(dir, uMoonDir)
  const right = normalize(vec3(uMoonDir.z.negate(), 0, uMoonDir.x))
  const moonUp = cross(right, uMoonDir)
  const local = vec2(dot(dir, right), dot(dir, moonUp)).div(0.047)
  const moonDisk = smoothstep(0.99882, 0.99897, moonDot).mul(horizonMask)
  const normal = vec3(local, sqrt(max(float(1).sub(dot(local, local)), 0)))
  const litMoon = smoothstep(-0.045, 0.045, dot(normal, uLunarLight))
  const fraction = uLunarLight.z.add(1).mul(0.5)
  const terrain = texture(getCloudMap(), local.mul(vec2(0.24, 0.42)).add(0.5))
  const maria = smoothstep(0.32, 0.56, terrain.r.mul(0.55).add(terrain.b.mul(0.45)))
  const ivory = vec3(0.84, 0.97, 1.2).mul(maria.mul(0.39).add(0.61))
  const earthshine = vec3(0.012, 0.031, 0.075)
  const lunarFace = mix(earthshine, ivory, litMoon)
  const haloMoon = smoothstep(0.925, 1, moonDot)
    .pow(7)
    .mul(0.33)
    .add(smoothstep(0.994, 1, moonDot).pow(4).mul(0.4))
    .mul(fraction)
    .mul(horizonMask)
  const moonVisibility = air.night.mul(smoothstep(0, 0.025, fraction))
  const withMoon = mix(
    withSun.add(vec3(0.2, 0.53, 1).mul(haloMoon).mul(air.night)),
    lunarFace,
    moonDisk.mul(moonVisibility),
  )

  // --- Warm / cool horizon glow ------------------------------------------------------------
  // Flat direction on the water plane, dotted with the sun's azimuth. `(1 - up)^8` by squaring
  // three times (no `pow`) pins the glow into a band a few degrees deep.
  const flatDir = normalize(vec2(dir.x, dir.z).add(vec2(1e-5, 0)))
  const horizonWeight = float(1).sub(up)
  const horizon2 = horizonWeight.mul(horizonWeight)
  const horizon4 = horizon2.mul(horizon2)
  const horizon8 = horizon4.mul(horizon4)
  const sunAzimuth = dot(flatDir, uSunFlat)
  const warm = smoothstep(0.0, 1.0, sunAzimuth).mul(horizon8).mul(uHazeGlow).mul(horizonMask)
  const cool = smoothstep(0.0, 1.0, sunAzimuth.negate())
    .mul(horizon8)
    .mul(uHazeGlow)
    .mul(horizonMask)
  const withHaze = withMoon.add(uHazeWarm.mul(warm.mul(0.3))).add(uHazeCool.mul(cool.mul(0.2)))

  // Keep perspective for the high, wind-driven wisps, but give the cumulus a vertical
  // silhouette. Three complete revolutions around the cylinder leave no join behind the boat.
  const uvBase: Vec2Node = dir.xz.div(max(dir.y, 0.12)).mul(uCloudScale)
  const cloudTex = texture(getCloudMap(), uvBase.add(uCloudOffset))
  const storm = smoothstep(0.44, 0.86, uCloudCover)
  const high = smoothstep(0.93, 1.12, cloudTex.r.add(storm.mul(0.77))).mul(
    smoothstep(0.06, 0.38, up),
  )
  const highLight = smoothstep(0.1, 0.95, cloudTex.b).mul(0.48).add(0.22)
  const highSky = mix(
    withHaze,
    mix(uCloudShade, uCloudLit, highLight),
    high.mul(mix(0.13, 0.96, storm)),
  )
  const wispTex = texture(getCloudMap(), uvBase.mul(vec2(0.78, 1.56)).add(uWispOffset))
  const wispMask = smoothstep(0.58, 0.83, wispTex.g.add(cloudTex.b.sub(0.5).mul(0.19)))
    .mul(uWispy)
    .mul(smoothstep(0.09, 0.28, up))
  const cirrus = mix(highSky, uCloudLit, wispMask.mul(0.35))

  const longitude = atan(flatDir.x, flatDir.y.negate())
  const azimuth = longitude.mul(3 / (2 * Math.PI)).add(0.5)
  const bankUV = vec2(azimuth.add(uBankWind.x), up.mul(2.85))
  const warp = texture(getCloudMap(), bankUV.mul(vec2(5, 1.6)).add(uBankWind.y)).rb.sub(0.5)
  // An explicit level avoids selecting the coarsest mip across the atan wrap.
  const lobes = texture(bank, bankUV.add(warp.mul(vec2(0.004, 0.024)))).level(float(0))
  const side = dot(vec2(flatDir.y.negate(), flatDir.x), uSunFlat)
  const light = lobes.r.add(lobes.g.sub(0.5).mul(side).mul(0.43)).add(warp.x.mul(0.09))
  const value = smoothstep(0.16, 0.94, light)
    .mul(0.46)
    .add(smoothstep(0.4, 0.48, light).mul(0.2))
    .add(smoothstep(0.66, 0.77, light).mul(0.34))
  const bankColor = mix(uCloudShade, uCloudLit, value)
  const rim = lobes.b.mul(smoothstep(-0.85, 0.92, sunAzimuth))
  const distanceFade = smoothstep(0.003, 0.074, up).mul(mix(0.64, 1, smoothstep(0.01, 0.13, up)))
  const colorNode: Vec3Node = mix(cirrus, mix(bankColor, uCloudRim, rim), lobes.a.mul(distanceFade))

  const material = new MeshBasicNodeMaterial({
    side: BackSide,
    depthWrite: false,
    fog: false,
  })
  material.name = 'HelmSky'
  // Sample along this sight line, so the curtains and the darker water
  // beneath them have the same footprint even while sailing around a shower.
  const distant = air.at(cameraPosition.xz.add(flatDir.mul(235)))
  const near = air.at(cameraPosition.xz.add(flatDir.mul(82)))
  const front = mix(distant, near, smoothstep(0.045, 0.32, up))
  const h = longitude.mul(1 / Math.PI).sub(air.clock.mul(0.0018))
  const roll = texture(getCloudMap(), vec2(h.mul(4), up.mul(1.65).add(0.216)))
  const rip = texture(getCloudMap(), vec2(h.mul(9), up.mul(3.8).add(0.2)))
  const rainCoord = h.add(up.mul(0.12))
  const wisps = texture(getCloudMap(), vec2(rainCoord.mul(16), up.mul(0.41).add(0.36)))
  const streak = texture(
    getCloudMap(),
    vec2(rainCoord.mul(71), up.mul(0.36).add(air.clock.mul(0.08))),
  )
  // A second, nearer tier of cumulus builds before the rain-bearing shelf.
  const bank2UV = vec2(
    longitude
      .mul(1 / Math.PI)
      .add(uBankWind.x)
      .add(0.38),
    up.mul(1.65).sub(0.068),
  )
  const puffs = texture(bank, bank2UV.add(warp.mul(vec2(0.006, 0.021)))).level(float(0))
  const puffColor = mix(
    uCloudShade,
    uCloudLit,
    smoothstep(0.2, 0.81, puffs.r.add(side.mul(puffs.g.sub(0.5)).mul(0.4))),
  )
  const puffMask = puffs.a.mul(smoothstep(0.12, 0.52, front.r)).mul(smoothstep(0.02, 0.11, up))
  const cloudLayer = mix(colorNode, mix(puffColor, uCloudRim, puffs.b.mul(0.75)), puffMask)
  const shape = roll.r.mul(0.16).add(rip.r.mul(0.066)).add(roll.b.mul(0.062)).add(up)
  const threshold = front.r.add(roll.r.sub(0.5).mul(0.47)).add(rip.r.sub(0.5).mul(0.19))
  const mask = smoothstep(0.53, 0.8, threshold)
    .mul(smoothstep(0.18, 0.22, shape))
    .mul(smoothstep(0.04, 0.49, front.g))
  const lit = roll.b
    .mul(0.13)
    .add(rip.b.mul(0.079))
    .add(roll.r.mul(0.18))
    .add(smoothstep(0.45, 0.51, roll.r.add(warp.g.mul(0.09))).mul(0.073))
    .add(smoothstep(0.31, 0.6, shape).mul(0.29))
  const wall = mix(vec3(0.007, 0.018, 0.047), vec3(0.145, 0.227, 0.329), lit).mul(
    air.night.mul(-0.76).add(1),
  )
  const mottle = smoothstep(0.27, 0.76, wisps.r.mul(0.52).add(streak.b.mul(0.13)).add(0.17))
  const drops = front.g.mul(smoothstep(0.19, 0.31, shape).oneMinus())
  const curtain = mix(vec3(0.045, 0.103, 0.156), vec3(0.26, 0.39, 0.5), mottle).mul(
    air.night.mul(-0.84).add(1),
  )
  const shafts = texture(
    getCloudMap(),
    vec2(side.sub(up.mul(0.16)).mul(2.1).add(uCloudOffset.x), up.mul(0.3)),
  )
  const shine = smoothstep(0.88, 0.999, sunDot)
    .mul(smoothstep(0.24, 0.83, shafts.b))
    .mul(0.026)
    .mul(air.sunset.add(0.48))
    .mul(air.night.oneMinus())
  const visibility = lobes.a
    .oneMinus()
    .mul(puffMask.oneMinus())
    .mul(moonDisk.oneMinus())
    .mul(smoothstep(0.07, 0.33, up))
  const skyUV = vec2(longitude.mul(1 / (2 * Math.PI)).add(0.5), up)
  const stars = texture(chart, skyUV).level(float(0)).r.pow(1.48).mul(visibility)
  const path = air.clock.div(23).add(0.49)
  const travel = path.fract().mul(23)
  const shooting = vec2(
    skyUV.x.sub(path.floor().mul(0.618).fract()).sub(travel.mul(0.087)),
    up.sub(0.43).add(travel.mul(0.18)),
  )
  const trail = shooting.x.mul(2.07).add(shooting.y).abs()
  const meteor = smoothstep(0.001, 0.006, trail)
    .oneMinus()
    .mul(smoothstep(-0.034, 0.0, shooting.x))
    .mul(step(shooting.x, 0))
    .mul(smoothstep(0.54, 0.72, travel).oneMinus())
    .mul(visibility)
  const skyLight = cloudLayer.add(vec3(1, 0.51, 0.22).mul(shine)).add(
    stars
      .add(meteor)
      .mul(vec3(0.68, 0.83, 1))
      .mul(air.night),
  )
  const skyRain = mix(mix(skyLight, curtain, drops.mul(0.78)), wall, mask)
  const haze = smoothstep(0, 0.12, up).oneMinus().mul(front.b.mul(0.46).add(0.5))
  material.colorNode = mix(skyRain.add(vec3(0.34, 0.49, 0.72).mul(air.flash)), uHorizon, haze)

  const setStorm = (storm: number): void => {
    const s = Math.min(Math.max(Number.isFinite(storm) ? storm : 0, 0), 1)
    uZenith.value.lerpVectors(ZENITH[0], ZENITH[1], s)
    uMid.value.lerpVectors(MID[0], MID[1], s)
    uHazeWarm.value.lerpVectors(HAZE_WARM[0], HAZE_WARM[1], s)
    uHazeCool.value.lerpVectors(HAZE_COOL[0], HAZE_COOL[1], s)
    uSunTint.value.lerpVectors(SUN_TINT[0], SUN_TINT[1], s)
    uCloudLit.value.lerpVectors(CLOUD_LIT[0], CLOUD_LIT[1], s)
    uCloudShade.value.lerpVectors(CLOUD_SHADE[0], CLOUD_SHADE[1], s)
    uCloudRim.value.lerpVectors(CLOUD_RIM[0], CLOUD_RIM[1], s)
    // The atmosphere owns the horizon colour for the whole scene.
    uSeaHaze.value.copy(uHorizon.value).multiplyScalar(0.88 - 0.08 * s)
    uSunDisc.value = 1 + (0.18 - 1) * s
    uHazeGlow.value = 1 + (1.35 - 1) * s
    uCloudCover.value = 0.44 + (0.86 - 0.44) * s
    uWispy.value = 0.38 + (0.48 - 0.38) * s
  }

  const setClock = (elapsed: number, windToDeg: number, storm: number): void => {
    const s = Math.min(Math.max(Number.isFinite(storm) ? storm : 0, 0), 1)
    const seconds = Math.max(Number.isFinite(elapsed) ? elapsed : 0, 0)
    const radians = (windToDeg * Math.PI) / 180
    // Scene wind convention: `wind_to = (sin theta, 0, -cos theta)` (the direction it blows toward).
    const toX = Math.sin(radians)
    const toZ = -Math.cos(radians)
    const cloudDrift = (CLOUD_DRIFT_CALM + CLOUD_DRIFT_STORM * s) * seconds
    const wispDrift = (WISP_DRIFT_CALM + WISP_DRIFT_STORM * s) * seconds
    // Subtracting the wind direction from the UV makes the pattern travel with the wind.
    uBankWind.value.set(
      wrap01(-toX * seconds * (0.0017 + s * 0.003)),
      wrap01(-toZ * seconds * 0.009),
    )
    uCloudOffset.value.set(wrap01(-toX * cloudDrift), wrap01(-toZ * cloudDrift))
    uWispOffset.value.set(wrap01(-toX * wispDrift), wrap01(-toZ * wispDrift))
  }

  setStorm(initialStorm)
  setClock(0, options.windToDeg ?? 0, initialStorm)

  return {
    material,
    uniforms: {
      uSunDir,
      uMoonDir,
      uLunarLight,
      uSunFlat,
      uZenith,
      uMid,
      uHorizon,
      uSeaHaze,
      uHazeWarm,
      uHazeCool,
      uSunTint,
      uSunDisc,
      uHazeGlow,
      uCloudScale,
      uBankWind,
      uCloudOffset,
      uWispOffset,
      uCloudCover,
      uCloudLit,
      uCloudShade,
      uCloudRim,
      uWispy,
    },
    setStorm,
    setClock,
    dispose() {
      material.dispose()
    },
  }
}
