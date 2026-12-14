// Port of games/helm-lab/shaders/cel_surface.gdshader to Three.js r187 TSL.
//
// The Godot shader is a four-band cel surface (hull timber, spars, terrain, baked props) with a
// UV-free, model-space "hand-inked timber" layer: caulked strake seams, staggered butt joints,
// per-plank tone and a small normal bevel the band ramp catches as a plank edge. Everything is
// evaluated from object-space position/normal, so the wood stays locked to the hull while the
// ship pitches, rolls and yaws.
//
// Two differences from the Godot source are deliberate:
//
//  * Colour space. Godot Compatibility hands `source_color` uniforms and mesh COLOR to the
//    fragment stage as sRGB, so the shader mixes in linear space and re-encodes ALBEDO through
//    `lab_engine_inverse()`. Three.js r187 works in linear-sRGB natively (`new Color(hex)` is
//    already linear), so every colour here is linear and there is no encode round trip.
//  * Plank modes are a build-time choice, not a `u_plank_mode` uniform. `createCelMaterial`
//    compiles the plank graph only for `plankMode` 1-3 and leaves islands, props, buoys and brass
//    on a flat, seam-free colour node (zero plank ALU). `uPlankStrength` stays a live uniform so
//    the LAB_PLANK_SHADING A/B toggle keeps working without a recompile.
//
// Program sharing: Three caches a shader program by its generated source text, so every value
// baked in as a JS literal (`vec3(0.6, 0.42, 0.22)`, `float(18)`) would compile a separate
// program per material, while a uniform keeps one text for all of them. Every per-material value
// in this file is therefore a uniform — albedo, boot-top colour, band ramp, specular and the whole
// plank set — and the boot-top and specular lobe are compiled for all materials (zero-width /
// zero-strength uniforms gate them off), so one program covers each of the four plank modes
// (times vertex colours) instead of one per material.
//
// The band ramp and the plank graph are branchless node expressions. The Godot shader's
// `if (fw_u < 0.75)` fast-out is reproduced as a soft gate: every seam/bevel/grain term is
// already multiplied by a `1 - smoothstep(...)` footprint fade that reaches exactly zero at the
// same distance, so the values are identical while all `fwidth()` calls stay in uniform control
// flow (WGSL requires that; GLSL tolerates the Godot form but WebGPU would reject it).

import {
  abs,
  attribute,
  cameraPosition,
  clamp,
  diffuseColor,
  dot,
  Fn,
  float,
  floor,
  fract,
  fwidth,
  length,
  max,
  min,
  mix,
  normalLocal,
  normalView,
  normalWorld,
  output,
  positionLocal,
  positionViewDirection,
  positionWorld,
  pow,
  select,
  sin,
  smoothstep,
  step,
  transformNormalToView,
  uniform,
  varying,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import {
  Color,
  FrontSide,
  type LightingContext,
  LightingModel,
  type LightingModelDirectInput,
  MeshToonNodeMaterial,
  type MeshToonNodeMaterialParameters,
  type Node,
  type NodeBuilder,
  type Side,
  type UniformNode,
  Vector3,
} from 'three/webgpu'
import type { Atmosphere } from './atmosphere.ts'
import { applyLinearDepthFog, createFogUniforms, FOG_DENSITY } from './fog.ts'

/** Godot `u_band_lo` / `u_band_mid` / `u_band_hi`: the four-band ramp thresholds. */
const BAND_LO = 0.04
const BAND_MID = 0.3
const BAND_HI = 0.58

/** Caulked seam ink (#141f26), linear. */
const SEAM_INK_HEX = 0x141f26
/** Godot `u_albedo` default: sRGB (0.60, 0.42, 0.22). */
const DEFAULT_ALBEDO_HEX = 0x996b38
/** Godot `u_underwater` default: the hull's #123039 marine-ink boot-top. */
const DEFAULT_UNDERWATER_HEX = 0x123039

/** `0` flat cel, `1` hull strakes, `2` deck/bulkhead planking, `3` trim and spars. */
export type PlankMode = 0 | 1 | 2 | 3

/**
 * Four-band sun-facing lighting model.
 *
 * Unlike Godot's `light()` the sun is not divided by PI: Godot's directional LIGHT_COLOR is
 * pi-scaled for its Lambert BRDF, while Three's `lightColor` is radiance and BRDF_Lambert already
 * carries the 1/PI, so `lightColor * level * albedo` is the same quantity.
 */
export class CelLightingModel extends LightingModel {
  readonly uBandFloor: UniformNode<'float'>
  readonly uBandStep: UniformNode<'float'>
  readonly uLightScale: UniformNode<'float'>
  readonly uSpecular: UniformNode<'float'>
  readonly uShininess: UniformNode<'float'>

  constructor(options: CelLightingOptions = {}) {
    super()
    this.uBandFloor = uniform(options.bandFloor ?? 0)
    this.uBandStep = uniform(options.bandStep ?? 0.3)
    this.uLightScale = uniform(options.lightScale ?? 1)
    // A material without a glint keeps the node and zeroes the uniform: dropping the lobe from the
    // graph would split the program cache, and `sun * 0` adds nothing to the reflected light.
    this.uSpecular = uniform(options.specularEnabled === false ? 0 : (options.specular ?? 0))
    this.uShininess = uniform(options.shininess ?? 18)
  }

  override direct({ lightDirection, lightColor, reflectedLight }: LightingModelDirectInput): void {
    const toLight = lightDirection as Node<'vec3'>
    const sun = lightColor as Node<'vec3'>
    const ndl = normalView.dot(toLight)

    const band = step(BAND_LO, ndl).add(step(BAND_MID, ndl)).add(step(BAND_HI, ndl))
    const level = mix(
      min(this.uBandFloor.add(band.mul(this.uBandStep)), 1),
      smoothstep(-0.36, 0.94, ndl),
      0.28,
    )

    const directDiffuse = reflectedLight.directDiffuse as Node<'vec3'>
    directDiffuse.addAssign(sun.mul(level).mul(this.uLightScale).mul(diffuseColor.rgb))

    const halfDir = toLight.add(positionViewDirection).normalize()
    const ndh = normalView.dot(halfDir).clamp(0, 1)
    const lobe = smoothstep(0.38, 0.52, pow(ndh, this.uShininess)).mul(step(0, ndl))

    const directSpecular = reflectedLight.directSpecular as Node<'vec3'>
    directSpecular.addAssign(sun.mul(lobe.mul(this.uSpecular)))
  }

  override indirect(builder: NodeBuilder): void {
    const context = builder.context as LightingContext
    const irradiance = context.irradiance as Node<'vec3'>
    const ambientOcclusion = context.ambientOcclusion as Node<'float'>
    const indirectDiffuse = context.reflectedLight.indirectDiffuse as Node<'vec3'>
    indirectDiffuse.addAssign(irradiance.mul(diffuseColor.rgb).mul(ambientOcclusion))
  }
}

export interface CelLightingOptions {
  /** `u_band_floor`: small wrap fill the darkest band keeps. */
  bandFloor?: number
  /** `u_band_step`: spacing of the four levels. */
  bandStep?: number
  /** `u_light_scale`: overall sun multiplier. */
  lightScale?: number
  /** `u_specular`: one quantised toon glint (brass, varnished rails, wet planking). */
  specular?: number
  /** `u_shininess`: toon glint exponent. */
  shininess?: number
  /**
   * Zero the glint through `uSpecular`. The lobe stays in the graph (so every cel material shares
   * a program); this only mutes its contribution. Defaults to `specular > 0`.
   */
  specularEnabled?: boolean
}

/** Material that routes the shared fog pass through Godot's linear-depth exponential fog. */
export class CelSurfaceMaterial extends MeshToonNodeMaterial {
  private readonly lightingModel: CelLightingModel
  private readonly fogColor: UniformNode<'vec3'>
  private readonly fogDensity: UniformNode<'float'>

  constructor(
    lightingModel: CelLightingModel,
    fog: { color: UniformNode<'vec3'>; density: UniformNode<'float'> },
    parameters?: MeshToonNodeMaterialParameters,
  ) {
    super(parameters)
    this.lightingModel = lightingModel
    this.fogColor = fog.color
    this.fogDensity = fog.density
  }

  override setupLightingModel(): CelLightingModel {
    return this.lightingModel
  }

  override setupFog(_builder: NodeBuilder, outputNode: Node): Node {
    output.assign(outputNode)
    return vec4(applyLinearDepthFog(output.rgb, this.fogColor, this.fogDensity), output.a)
  }
}

// --- Plank helpers (Dave Hoskins hashes, exactly as the Godot shader) ----------------------

const hash11 = Fn(([p]: [Node<'float'>]) => {
  const q = fract(p.mul(0.1031))
  const r = q.mul(q.add(33.33))
  const square = r.mul(r.add(r))
  return fract(square)
})

const hash21 = Fn(([p]: [Node<'vec2'>]) => {
  const p3 = fract(vec3(p.x, p.y, p.x).mul(vec3(0.1031, 0.103, 0.0973)))
  // `p3 += dot(p3, p3.yzx + 33.33)` adds the scalar to every component before the final mix.
  const mixed = p3.add(dot(p3, p3.yzx.add(33.33)))
  return fract(mixed.x.add(mixed.y).mul(mixed.z))
})

/**
 * Caulked seam coverage in 0..1 at each integer boundary of `t`. `halfWidth` is the groove half
 * width in cell units, so the groove keeps its real ~2 cm size up close; `footprint` widens it to
 * one pixel and fades it out before a pixel spans most of a cell (that is what kills moire).
 */
const seamFw = Fn(([t, halfWidth, footprint]: [Node<'float'>, Node<'float'>, Node<'float'>]) => {
  const fade = float(1).sub(smoothstep(0.2, 0.75, footprint))
  const f = fract(t)
  const d = min(f, float(1).sub(f))
  const edge = max(halfWidth, footprint.mul(0.85))
  const groove = float(1).sub(smoothstep(edge, edge.add(footprint.mul(1.2)), d))
  return groove.mul(fade)
})

const seam = Fn(([t, halfWidth]: [Node<'float'>, Node<'float'>]) =>
  seamFw(t, halfWidth, max(fwidth(t), 1e-5)),
)

/** Convex plank bevel: +1 on the upper lip, -1 on the lower lip, 0 mid-board. */
const bevelFw = Fn(([t, footprint]: [Node<'float'>, Node<'float'>]) => {
  const f = fract(t)
  const fade = float(1).sub(smoothstep(0.15, 0.55, footprint))
  const lip = 0.18
  const top = smoothstep(float(1).sub(lip), 1, f)
  const bottom = float(1).sub(smoothstep(0, lip, f))
  return clamp(top.sub(bottom), -1, 1).mul(fade)
})

/** Long grain streaks and tone variation melt away before their wavelength reaches a pixel. */
const grainFade = Fn(([along]: [Node<'float'>]) =>
  float(1).sub(smoothstep(0.04, 0.3, fwidth(along))),
)

// --- Plank uniforms ------------------------------------------------------------------------

export interface PlankUniforms {
  /** Live `LAB_PLANK_SHADING` A/B strength; 0 flattens the plating to plain cel. */
  readonly plankStrength: UniformNode<'float'>
  readonly plankWidth: UniformNode<'float'>
  readonly plankLength: UniformNode<'float'>
  readonly sheerCurve: UniformNode<'float'>
  readonly seamDarkness: UniformNode<'float'>
  readonly bevelStrength: UniformNode<'float'>
  readonly toneVariation: UniformNode<'float'>
  readonly waterlineY: UniformNode<'float'>
  readonly waterlineWidth: UniformNode<'float'>
}

interface PlankGraph {
  readonly colorNode: Node<'vec3'>
  readonly normalNode: Node<'vec3'>
  /** Raw seam coverage 0..1, reused by the boot-top's retained ink. */
  readonly seamCoverage: Node<'float'>
}

/**
 * Compile the model-space plank graph for one mode.
 *
 * Every branch of the Godot fragment stage is folded into `select()` on the interpolated object
 * normal: the two sides of a mode are cheap arithmetic and the GPU evaluates both, which keeps
 * the fragment stage branch-free (and therefore the `fwidth()` calls in uniform control flow).
 */
function buildPlankGraph(
  mode: Exclude<PlankMode, 0>,
  albedo: Node<'vec3'>,
  localPosition: Node<'vec3'>,
  u: PlankUniforms,
): PlankGraph {
  const localNormal = varying(normalLocal.normalize(), 'vLocalNrm')

  const normalY = abs(localNormal.y)
  const along = select(
    abs(localNormal.z).greaterThan(abs(localNormal.x)),
    localPosition.x,
    localPosition.z,
  )
  const plankWidth = max(u.plankWidth, 0.02)
  const plankLength = max(u.plankLength, 0.1)

  let tone: Node<'float'>
  let seamCoverage: Node<'float'>
  let bevel: Node<'float'>
  let bevelAxis: Node<'vec3'>

  if (mode === 1) {
    // Hull strakes: horizontal courses on the flanks and transom, following the sheer.
    const yCurve = localPosition.y.sub(u.sheerCurve.mul(localPosition.z).mul(localPosition.z))
    const strakeU = yCurve.div(plankWidth)
    const strakeRow = floor(strakeU)
    const strakeV = along.div(plankLength).add(hash11(strakeRow).mul(3.7))
    const strakeCol = floor(strakeV)
    const strakeTone = hash21(vec2(strakeRow, strakeCol)).sub(0.5).mul(2).mul(u.toneVariation)
    const footprint = max(fwidth(strakeU), 1e-5)
    const strake = seamFw(strakeU, float(0.01).div(plankWidth), footprint)
    const butt = seam(strakeV, float(0.007).div(plankLength))
    const streak = sin(along.mul(9).add(strakeRow.mul(2.1)).add(strakeCol.mul(0.7)))
      .mul(0.018)
      .mul(float(1).sub(strake))
      .mul(grainFade(along))

    // Sheer rail / bulwark top: long fore-aft timber variation, no horizontal banding.
    const railRow = floor(localPosition.z.div(plankLength))
    const railTone = hash21(vec2(railRow, 3)).sub(0.5).mul(u.toneVariation)
    const railStreak = sin(localPosition.z.mul(5).add(localPosition.x.mul(7)))
      .mul(0.012)
      .mul(grainFade(localPosition.z))

    const flank = normalY.lessThan(0.72)
    tone = select(flank, strakeTone.add(streak), railTone.add(railStreak))
    seamCoverage = select(flank, max(strake, butt.mul(0.85)), float(0))
    bevel = select(flank, bevelFw(strakeU, footprint), float(0))
    bevelAxis = vec3(0, 1, 0)
  } else if (mode === 2) {
    // Deck and bulkhead planking: the layout follows the local normal, so one deck material lays
    // fore-aft boards on a deck and horizontal courses on a wall.
    const deckU = localPosition.x.div(plankWidth).add(0.5)
    const deckRow = floor(deckU)
    const deckV = localPosition.z.div(plankLength).add(hash11(deckRow).mul(4.3))
    const deckCol = floor(deckV)
    const deckTone = hash21(vec2(deckRow, deckCol)).sub(0.5).mul(2).mul(u.toneVariation)
    const deckFootprint = max(fwidth(deckU), 1e-5)
    const board = seamFw(deckU, float(0.011).div(plankWidth), deckFootprint)
    const deckButt = seam(deckV, float(0.009).div(plankLength))
    const deckStreak = sin(localPosition.z.mul(6).add(deckRow.mul(1.7)))
      .mul(0.014)
      .mul(float(1).sub(board))
      .mul(grainFade(localPosition.z))

    // Vertical bulkhead / forecastle / quarterdeck / cabin wall: horizontal courses with
    // staggered joints and a sparse vertical timber frame.
    const course = plankWidth.mul(0.85)
    const wallU = localPosition.y.div(course)
    const wallRow = floor(wallU)
    const wallV = along.div(plankLength).add(hash11(wallRow).mul(4.3))
    const wallCol = floor(wallV)
    const wallTone = hash21(vec2(wallRow, wallCol)).sub(0.5).mul(2).mul(u.toneVariation)
    const wallFootprint = max(fwidth(wallU), 1e-5)
    const wallCourse = seamFw(wallU, float(0.011).div(course), wallFootprint)
    const wallButt = seam(wallV, float(0.008).div(plankLength))
    const frame = seam(along.div(2.6).add(0.37), float(0.011).div(2.6)).mul(0.45)
    const wallStreak = sin(along.mul(7).add(wallRow.mul(1.9)).add(wallCol.mul(0.6)))
      .mul(0.013)
      .mul(float(1).sub(wallCourse))
      .mul(grainFade(along))

    const isDeck = normalY.greaterThanEqual(0.55)
    tone = select(isDeck, deckTone.add(deckStreak), wallTone.add(wallStreak))
    seamCoverage = select(
      isDeck,
      max(board, deckButt.mul(0.9)),
      max(max(wallCourse, wallButt.mul(0.9)), frame),
    )
    bevel = select(isDeck, bevelFw(deckU, deckFootprint), bevelFw(wallU, wallFootprint))
    bevelAxis = select(isDeck, vec3(1, 0, 0), vec3(0, 1, 0))
  } else {
    // Trim and spars: elongated grain along the dominant timber axis only. No seams or bevel, or
    // a sloped spar picks up faint diagonal ring bands.
    const toneScale = u.toneVariation.mul(0.65)
    const flatRow = floor(localPosition.x.div(plankWidth))
    const flatTone = hash21(vec2(flatRow, 5)).sub(0.5).mul(2).mul(toneScale)
    const flatStreak = sin(localPosition.x.mul(8).add(localPosition.z.mul(3)))
      .mul(0.01)
      .mul(grainFade(localPosition.x))
    const uprightRow = floor(localPosition.y.div(plankWidth))
    const uprightTone = hash21(vec2(uprightRow, 9)).sub(0.5).mul(2).mul(toneScale)
    const uprightStreak = sin(
      localPosition.y.mul(8).add(localPosition.x.mul(3)).add(localPosition.z.mul(2)),
    )
      .mul(0.01)
      .mul(grainFade(localPosition.y))

    const isTop = normalY.greaterThanEqual(0.6)
    tone = select(isTop, flatTone.add(flatStreak), uprightTone.add(uprightStreak))
    seamCoverage = float(0)
    bevel = float(0)
    bevelAxis = select(isTop, vec3(1, 0, 0), vec3(0, 1, 0))
  }

  // Tone before the seams, seams before the paint. A slight per-channel skew makes a positive
  // tone warm and a negative one cool, like hand-mixed plank stock rather than value noise.
  // Long cathedral grain with a slowly changing cross-section. Attenuate it when
  // the projected wood fibres are smaller than a pixel.
  const across = mode === 2 ? localPosition.x : localPosition.y
  const run = mode === 2 ? localPosition.z : along
  const grain = across
    .mul(106)
    .add(sin(run.mul(3.7).add(across.mul(17))).mul(1.7))
    .add(sin(run.mul(7.6).sub(across.mul(4))).mul(0.56))
  const fibres = sin(grain)
    .mul(0.055)
    .add(sin(grain.mul(2.3)).mul(0.022))
    .mul(float(1).sub(smoothstep(1.2, 3.6, fwidth(grain))))
  const toneAmount = tone.add(fibres).mul(u.plankStrength)
  const tint = vec3(
    float(1).add(toneAmount),
    float(1).add(toneAmount.mul(0.85)),
    float(1).add(toneAmount.mul(0.65)),
  )
  let color = albedo.mul(max(tint, vec3(0)))
  const ink = clamp(seamCoverage.mul(u.seamDarkness).mul(u.plankStrength), 0, 1)
  const seamInkNode = vec3(...rgbOf(SEAM_INK_HEX))
  color = mix(color, seamInkNode, ink)

  // Object-space bevel, carried into view space once. The tangent is projected orthogonal to the
  // object normal; `max(length, 1e-4)` keeps a degenerate tangent from producing a NaN normal,
  // and the tilt is already zero when `u_plank_strength` is zero.
  const tilt = bevel.mul(u.bevelStrength).mul(u.plankStrength)
  const tangent = bevelAxis.sub(localNormal.mul(dot(bevelAxis, localNormal)))
  const bentNormal = localNormal.add(tangent.div(max(length(tangent), 1e-4)).mul(tilt)).normalize()

  return {
    colorNode: color,
    normalNode: transformNormalToView(bentNormal).normalize(),
    seamCoverage,
  }
}

/**
 * Marine-ink boot-top: `1 - smoothstep(y, y + width, localY)` is 1 well below the mean waterline
 * and 0 above the band, so the hull's local y = 0 reads as a painted waterline rather than a depth
 * calculation. A third of the seam ink survives below the band so the lower hull still reads as
 * planked timber instead of flat paint.
 *
 * Every material compiles this (one program per plank mode instead of one per waterline setup);
 * `step(0.0001, uWaterlineWidth)` makes the mix amount exactly zero when the band is off.
 */
function applyBootTop(
  color: Node<'vec3'>,
  seamCoverage: Node<'float'>,
  underwater: Node<'vec3'>,
  localPosition: Node<'vec3'>,
  u: PlankUniforms,
): Node<'vec3'> {
  const seamInkNode = vec3(...rgbOf(SEAM_INK_HEX))
  const waterlineTop = u.waterlineY.add(max(u.waterlineWidth, 0.0001))
  const boot = float(1)
    .sub(smoothstep(u.waterlineY, waterlineTop, localPosition.y))
    .mul(step(0.0001, u.waterlineWidth))
  const lowerInk = clamp(seamCoverage.mul(u.seamDarkness).mul(u.plankStrength).mul(0.35), 0, 1)
  const lower = mix(underwater, seamInkNode, lowerInk)
  return mix(color, lower, boot)
}

// --- Material factory ----------------------------------------------------------------------

export interface CelMaterialOptions extends CelLightingOptions {
  air?: Atmosphere
  litWindows?: boolean
  masonry?: boolean
  /** Base albedo; sRGB hex / CSS string / `Color`. Linearised through `new Color()`. */
  albedo?: number | string | Color
  /** Boot-top marine-ink colour (sRGB hex / CSS string / `Color`). */
  underwater?: number | string | Color
  /** `0` flat cel, `1` hull strakes, `2` deck/bulkhead, `3` trim/spars. Defaults to `0`. */
  plankMode?: PlankMode
  /** Initial `u_plank_strength`; ignored for `plankMode` 0. Defaults to `1`. */
  plankStrength?: number
  /** Plank / strake / course width, metres of local space. */
  plankWidth?: number
  /** Butt-joint spacing, metres of local space. */
  plankLength?: number
  /** Parabolic sheer lift (`y - sheerCurve * z * z`), scaled per hull class. */
  sheerCurve?: number
  /** Ink strength of a caulked seam. */
  seamDarkness?: number
  /** Normal tilt across the bevel lips. */
  bevelStrength?: number
  /** Per-plank warm/cool value variation. */
  toneVariation?: number
  /** Waterline height in local space (Godot `u_waterline_y`). */
  waterlineY?: number
  /**
   * Boot-top band width. 0 gates the band off through the uniform (the nodes stay in the graph so
   * every material keeps the same program); the hull passes its real width up front.
   */
  waterlineWidth?: number
  /** Terrain islands and instanced buoys multiply their vertex/instance colour. */
  vertexColors?: boolean
  side?: Side
  /** Fog density override; defaults to `FOG_DENSITY`. */
  fogDensity?: number
}

/** Typed handle so the game can retune without rebuilding the material. */
export interface CelMaterialHandle {
  readonly material: CelSurfaceMaterial
  readonly lighting: CelLightingModel
  readonly uniforms: PlankUniforms
  /** Live `LAB_PLANK_SHADING` A/B: 0 flattens the plating, 1 restores it. */
  setPlankStrength(value: number): void
  /**
   * Move / resize the marine-ink boot-top. Every material compiles the band; a width of 0 gates it
   * off at the uniform, so a flat prop can turn it on later without a recompile.
   */
  setWaterline(y: number, width: number): void
  dispose(): void
}

/**
 * Build one cel surface material.
 *
 * `plankMode: 0` compiles only the flat colour node (islands, props, buoys, brass, glass); modes
 * 1-3 add the model-space plank graph and the bevel normal. Both are otherwise the same shared
 * four-band sun ramp, hemisphere ambient, marine-ink boot-top and linear-depth fog, so the only
 * program split is plank mode and vertex colours.
 */
export function createCelMaterial(options: CelMaterialOptions = {}): CelMaterialHandle {
  const mode = options.plankMode ?? 0
  const lighting = new CelLightingModel(options)
  const air = options.air
  const fog = air?.fog ?? createFogUniforms(options.fogDensity ?? FOG_DENSITY)

  const material = new CelSurfaceMaterial(lighting, fog, {
    side: options.side ?? FrontSide,
    vertexColors: options.vertexColors ?? false,
  })

  const uniforms: PlankUniforms = {
    plankStrength: uniform(options.plankStrength ?? (mode === 0 ? 0 : 1)),
    plankWidth: uniform(options.plankWidth ?? 0.24),
    plankLength: uniform(options.plankLength ?? 2.6),
    sheerCurve: uniform(options.sheerCurve ?? 0),
    seamDarkness: uniform(options.seamDarkness ?? 0.55),
    bevelStrength: uniform(options.bevelStrength ?? 0.18),
    toneVariation: uniform(options.toneVariation ?? 0.065),
    waterlineY: uniform(options.waterlineY ?? -1000),
    waterlineWidth: uniform(options.waterlineWidth ?? 0),
  }

  // Colours are uniforms, never `vec3(...)` literals: a literal is baked into the generated source,
  // so every albedo would compile its own program instead of sharing one per plank mode.
  const albedoNode = uniform(new Vector3(...rgbOf(options.albedo ?? DEFAULT_ALBEDO_HEX)))
  const underwaterNode = uniform(
    new Vector3(...rgbOf(options.underwater ?? DEFAULT_UNDERWATER_HEX)),
  )

  // One `vLocalPos` per material, whether it feeds the plank graph, the boot-top or both.
  const localPosition = varying(positionLocal, 'vLocalPos')
  let colorNode: Node<'vec3'> = albedoNode
  let seamCoverage: Node<'float'> = float(0)

  if (mode !== 0) {
    const graph = buildPlankGraph(mode, albedoNode, localPosition, uniforms)
    colorNode = graph.colorNode
    seamCoverage = graph.seamCoverage
    material.normalNode = graph.normalNode
  }

  if (options.masonry) {
    // Stagger the cut stones on each course, and keep the joints off the horizontal caps.
    const n = varying(normalLocal, 'vStoneNormal')
    const row = localPosition.y.mul(1.8)
    const col = select(abs(n.z).greaterThan(abs(n.x)), localPosition.x, localPosition.z)
      .mul(0.93)
      .add(floor(row).mul(0.5))
    const joints = max(seam(row, float(0.018)), seam(col, float(0.016)))
    const tone = hash21(vec2(floor(row), floor(col)))
      .sub(0.5)
      .mul(0.19)
    colorNode = colorNode.mul(
      float(1)
        .add(tone)
        .sub(joints.mul(0.37).mul(float(1).sub(abs(n.y)))),
    )
  }

  if (air) {
    if (options.vertexColors) {
      const sway = sin(
        positionLocal.x.mul(0.48).add(positionLocal.z.mul(0.31)).add(air.clock.mul(2.68)),
      ).mul(0.21)
      const bend = attribute('palmFlex', 'float').mul(sway.add(0.24).add(air.rain.mul(0.69)))
      material.positionNode = positionLocal.add(air.wind.mul(bend))
    }
    const cloud = air.at(positionWorld.xz).r
    colorNode = colorNode.mul(mix(vec3(1), vec3(0.63, 0.77, 0.87), cloud))
    if (mode !== 0) {
      // A sky sheen appears on wet planks at grazing angles, then dries.
      const eye = cameraPosition.sub(positionWorld).normalize()
      const edge = dot(normalWorld, eye).abs().oneMinus().pow(3)
      const wet = air.wet.mul(smoothstep(0.34, 0.94, normalWorld.y))
      material.emissiveNode = air.fog.color.mul(wet.mul(edge.mul(0.54).add(0.055)))
      colorNode = colorNode.mul(wet.mul(-0.29).add(1))
    }
    if (options.litWindows) {
      material.emissiveNode = vec3(1, 0.413, 0.059).mul(
        air.night.add(air.rain.mul(0.37)).add(air.sunset.mul(0.36)),
      )
    }
  }
  material.colorNode = applyBootTop(
    colorNode,
    seamCoverage,
    underwaterNode,
    localPosition,
    uniforms,
  )

  return {
    material,
    lighting,
    uniforms,
    setPlankStrength(value: number): void {
      uniforms.plankStrength.value = value
    },
    setWaterline(y: number, width: number): void {
      uniforms.waterlineY.value = y
      uniforms.waterlineWidth.value = width
    },
    dispose(): void {
      material.dispose()
    },
  }
}

function rgbOf(value: number | string | Color): [number, number, number] {
  const color = value instanceof Color ? value : new Color(value)
  return [color.r, color.g, color.b]
}
