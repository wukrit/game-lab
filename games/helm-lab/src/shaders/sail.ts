// Port of games/helm-lab/shaders/sail.gdshader to Three.js r187 TSL.
//
// Helm Lab square sail, Prism Lab cel treatment.
//
// The mesh is a subdivided quad in the ship's XY plane: x in [-0.5, 0.5], y in [-1, 0], and the
// `y = 0` edge is pinned to the yardarm. `uReef` scales Y about that pin, so furling pulls the
// foot straight up onto the yard instead of shrinking the sail around its middle. The belly
// pushes along -Z (forward / windward), exactly matching the trim direction the rig rotates.
//
// Look: the canvas is a stepped warm ramp keyed to the same view-facing band Prism Lab's cel
// look uses (`floor(ndotv * 3.5) / 3.0`). The key is fixed in view space, so both faces of this
// zero-thickness, double-sided sheet read the same from every camera, and the billow normals
// sweep the cloth through the bands. The custom lighting model replaces the smooth Lambert term
// with a hard-step diffuse, so the sun reads as deliberate shadow bands instead of washing the
// ramp out. Hems, seams and stripe borders are drawn as in-surface ink because the sheet has no
// edge to catch.
//
// Colour: Three.js works in linear-sRGB, so `new Color('#hex')` is already the linear value the
// Godot palette pre-linearised on the CPU. No `lab_engine_inverse()` round trip is needed: the
// material writes linear colour and the renderer owns the output transform. GOLD/INK are the
// shader's own linear constants and stay untouched, exactly as in `sail.gdshader`.
//
// The luff ripple runs on the shared 120 s loop: harmonic 267 of TAU / 120 s (13.980087 rad/s)
// arrives as `uFlutterOmega`, never as a literal multiplying the clock.

import {
  abs,
  clamp,
  cos,
  diffuseColor,
  dot,
  float,
  floor,
  fract,
  fwidth,
  max,
  min,
  mix,
  normalView,
  positionGeometry,
  positionViewDirection,
  select,
  sin,
  smoothstep,
  step,
  transformNormalToView,
  uniform,
  uv,
  vec3,
} from 'three/tsl'
import {
  Color,
  DoubleSide,
  type LightingContext,
  LightingModel,
  type LightingModelDirectInput,
  MeshToonNodeMaterial,
  type Node,
  type NodeBuilder,
  Vector3,
} from 'three/webgpu'
import { createSurfaceFog } from './fog.ts'

/** Full turn, the `sin(PI * u)` frequency of the belly and its analytic normal. */
const PI = Math.PI

/** Godot `GOLD_LIN`: warm brass pinstripe framing the accent band. Already linear. */
const GOLD = vec3(0.98, 0.57, 0.115)
/** Godot `INK_LIN`: marine dark ink for the hem and seam stitching. Already linear. */
const INK = vec3(0.016, 0.018, 0.024)

/** Harmonic 267 of TAU / 120 s: the luff ripple (`u_flutter_omega`). */
const FLUTTER_OMEGA = (267 * (Math.PI * 2)) / 120

/** Game canvas colour (`view.gd` `#e8dac0`). */
const DEFAULT_SAIL_COLOR = '#e8dac0'
/** Sloop accent stripe (`#c0392b`). */
const DEFAULT_STRIPE_COLOR = '#c0392b'

/** A TSL scalar node. */
type FloatNode = Node<'float'>
/** A TSL RGB node. */
type Vec3Node = Node<'vec3'>
/** A scalar uniform: a float node whose `.value` the caller writes each tick. */
export type FloatUniform = FloatNode & { value: number }
/** An RGB uniform: a vec3 node whose `.value` the caller writes on a palette change. */
export type Vec3Uniform = Vec3Node & { value: Vector3 }

/** A linear-sRGB palette uniform: `new Color('#hex')` is already linear in Three. */
function linearColor(hex: string): Vec3Uniform {
  const c = new Color(hex)
  return uniform(new Vector3(c.r, c.g, c.b))
}

/** The cloth normal flipped toward the eye, so both faces of the sheet light alike. */
function flippedNormal(): Vec3Node {
  return select(dot(normalView, positionViewDirection).lessThan(0), normalView.negate(), normalView)
}

/** Anti-aliased in-surface ink: 1 inside `width` of `d`, feathered by `aa`. */
function inkBand(d: FloatNode, width: number | FloatNode, aa: FloatNode): FloatNode {
  const half = typeof width === 'number' ? float(width) : width
  return float(1).sub(smoothstep(half.sub(aa), half.add(aa), abs(d)))
}

/** Anti-aliased horizontal coach band: 1 inside [centre - width/2, centre + width/2]. */
function bandMask(centre: FloatNode, width: FloatNode, aa: FloatNode, v: FloatNode): FloatNode {
  const lo = centre.sub(width.mul(0.5))
  const hi = centre.add(width.mul(0.5))
  const mask = smoothstep(lo.sub(aa), lo.add(aa), v).mul(
    float(1).sub(smoothstep(hi.sub(aa), hi.add(aa), v)),
  )
  // Width 0 disables the band; a smoothstep with equal edges would still paint a line.
  return select(width.lessThanEqual(0), 0, mask)
}

/**
 * Three hard diffuse steps over the sun direction (Prism's graphic shading, driven by the actual
 * light), plus the canvas' through-light so the lee face stays warm instead of black.
 */
class SailLightingModel extends LightingModel {
  override direct({ lightColor, lightDirection, reflectedLight }: LightingModelDirectInput): void {
    const color = lightColor as Vec3Node
    const direction = lightDirection as Vec3Node
    const directDiffuse = reflectedLight.directDiffuse as Vec3Node
    const n = flippedNormal()

    const ndl = clamp(dot(n, direction), 0, 1)
    const through = clamp(dot(n.negate(), direction), 0, 1)
    const cel = smoothstep(0.06, 0.94, ndl).mul(0.51).add(0.32)
    const lit = cel.add(through.mul(0.32))

    // `DIFFUSE_LIGHT += LIGHT_COLOR * ATTENUATION * cel`, with the albedo folded in exactly as
    // Godot's pipeline multiplies ALBEDO. Godot's LIGHT_COLOR is pi-scaled for its `light()`;
    // Three's `lightColor` is already radiance, so there is no 1/PI here — the same convention
    // as `CelLightingModel`, so canvas and hull timber read at the same sun brightness.
    directDiffuse.addAssign(color.mul(lit).mul(diffuseColor.rgb))
  }

  override indirect(builder: NodeBuilder): void {
    const context = builder.context as LightingContext
    const indirectDiffuse = context.reflectedLight.indirectDiffuse as Vec3Node
    // Hemisphere ambient: `ALBEDO * irradiance` in Godot's ambient pass, un-darkened like
    // `CelLightingModel.indirect`.
    indirectDiffuse.addAssign(
      (context.irradiance as Vec3Node)
        .mul(diffuseColor.rgb)
        .mul(context.ambientOcclusion as FloatNode),
    )
  }
}

export interface SailMaterialOptions {
  /** A roundel for the lower course. */
  windRose?: boolean
  /** Canvas colour; the game default is `#e8dac0`. */
  sailColor?: string
  /** Accent stripe colour; the sloop default is `#c0392b`. */
  stripeColor?: string
  /** Accent band A centre in UV space (0 = yard, 1 = foot). */
  bandACenter?: number
  /** Accent band A full height in UV space; 0 disables it. */
  bandAWidth?: number
  /** Accent band B centre in UV space. */
  bandBCenter?: number
  /** Accent band B full height in UV space; 0 disables it. */
  bandBWidth?: number
  /** Local cloth camber in metres; square sails keep 0.58. */
  belly?: number
  /** 1 on the headsails: pins the luff flutter to the stay. */
  luffPin?: number
  /** 1 = fit-pass normal/hem treatment (UV2 carries x scale and true edge distance). */
  clothMode?: number
  /** Luff flutter amplitude in metres. */
  flutterAmp?: number
}

/** Reactive uniforms of the sail material. */
export interface SailUniforms {
  /** Wrapped 120 s sim clock. */
  uTime: FloatUniform
  /** Harmonic 267 of TAU / 120 s (13.980087). */
  uFlutterOmega: FloatUniform
  /** Luff flutter amplitude in metres. */
  uFlutterAmp: FloatUniform
  /** Windward billow, 0..1 from the sim. */
  uBillow: FloatUniform
  /** Luff ripple gain, 0..1 from the sim. */
  uLuff: FloatUniform
  /** Furl factor: 1 = full canvas, 0 = furled to the yard. */
  uReef: FloatUniform
  /** Drawing efficiency, 0..1; lifts the canvas and the fill emission. */
  uEfficiency: FloatUniform
  /** Local cloth camber in metres. */
  uBelly: FloatUniform
  /** Eased |side| for a headsail: flattens the camber at the centreline. */
  uCamber: FloatUniform
  /** 1 pins the headsail luff/head/tack rows so no flutter lifts them off the stay. */
  uLuffPin: FloatUniform
  /** 1 = fit-pass UV2 treatment, 0 = the legacy rectangular-UV treatment. */
  uClothMode: FloatUniform
  /** Canvas colour (linear). */
  uSailColor: Vec3Uniform
  /** Accent stripe colour (linear). */
  uStripeColor: Vec3Uniform
  /** Accent band A centre in UV space. */
  uBandACenter: FloatUniform
  /** Accent band A full height in UV space. */
  uBandAWidth: FloatUniform
  /** Accent band B centre in UV space. */
  uBandBCenter: FloatUniform
  /** Accent band B full height in UV space. */
  uBandBWidth: FloatUniform
}

export interface SailMaterial {
  material: MeshToonNodeMaterial
  uniforms: SailUniforms
}

/**
 * Build the sail material.
 *
 * One material covers a square course and a tapering headsail: `belly`, `luffPin` and
 * `clothMode` select the cloth's shape treatment, while the accent bands come from the class
 * palette. The vertex stage furls, bellows and flutters the sheet and publishes its analytic
 * normal; the fragment stage posts the four-step canvas ramp, the accent bands with brass
 * pinstripes, the 5x4 seam grid and the hem binding.
 */
export function createSailMaterial(opts: SailMaterialOptions = {}): SailMaterial {
  const uTime = uniform(0)
  const uFlutterOmega = uniform(FLUTTER_OMEGA)
  const uFlutterAmp = uniform(opts.flutterAmp ?? 0.14)
  const uBillow = uniform(0)
  const uLuff = uniform(0)
  const uReef = uniform(1)
  const uEfficiency = uniform(0)
  const uBelly = uniform(opts.belly ?? 0.58)
  const uCamber = uniform(1)
  const uLuffPin = uniform(opts.luffPin ?? 0)
  const uClothMode = uniform(opts.clothMode ?? 1)
  const uSailColor = linearColor(opts.sailColor ?? DEFAULT_SAIL_COLOR)
  const uStripeColor = linearColor(opts.stripeColor ?? DEFAULT_STRIPE_COLOR)
  const uBandACenter = uniform(opts.bandACenter ?? 0.52)
  const uBandAWidth = uniform(opts.bandAWidth ?? 0.24)
  const uBandBCenter = uniform(opts.bandBCenter ?? 0.91)
  const uBandBWidth = uniform(opts.bandBWidth ?? 0.1)

  // --- Vertex stage -----------------------------------------------------------------------
  // UV2 (Three's `uv1`) carries the local x scale and the true cloth-edge distance, so a
  // tapering triangular jib is lit and bound like the rectangular course.
  const p: Vec3Node = positionGeometry
  const uvNode = uv()
  const u = uvNode.x
  const v = uvNode.y
  const clothUv = uv(1)
  const xScale = max(clothUv.x, 0.0001)
  const hemDistUv2: FloatNode = clothUv.y

  // Furl about the yardarm: y = 0 stays put, the foot rises to it.
  const y = p.y.mul(uReef)

  // Windward belly, strongest at the middle of the cloth. It follows the simulated billow
  // (uBillow) and the eased tack camber; the square sails keep camber 1 and their old ramp.
  const belly = sin(float(PI).mul(u))
    .mul(sin(float(PI).mul(v)))
    .mul(uBelly)
    .mul(uBillow)
    .mul(uCamber)
  // Travelling luff ripple; damped by the reefed area so a furled sail stops flapping.
  const flutterRaw = sin(u.mul(16).sub(uFlutterOmega.mul(uTime)))
    .mul(sin(v.mul(5)))
    .mul(uLuff)
    .mul(uFlutterAmp)
    .mul(uReef)
  // The jib's luff (u=0) and its head/tack rows (v=0/1) are its hoist edge: no flutter may lift
  // them off the stay. The tack row is degenerate, so the v pin is what holds that corner.
  const pin = smoothstep(0, 0.1, u)
    .mul(smoothstep(0, 0.1, v))
    .mul(smoothstep(0, 0.1, float(1).sub(v)))
  const flutter = select(uLuffPin.greaterThan(0.5), flutterRaw.mul(pin), flutterRaw)

  // Square courses pull in at the leeches and lift along the loose foot. On the jib the
  // mesh already defines all three corners, so only the interior can move.
  const square = float(1).sub(uLuffPin)
  // Bundle the cloth into five swags between ties at rest. Blend into the same sheet
  // during hoist so a rolled sail never shows a compressed stack of horizontal stripes.
  const furled = square.mul(float(1).sub(smoothstep(0.08, 0.29, uReef)))
  const sag = sin(u.mul(5 * PI))
    .abs()
    .mul(furled)
  const arch = sin(u.mul(PI)).mul(v).mul(v).mul(0.13).mul(square).mul(uReef)
  const taper = float(1).sub(sin(v.mul(PI)).mul(square.sub(furled)).mul(0.083))
  const fold = u
    .mul(PI * 12)
    .add(v.mul(1.38))
    .add(sin(u.mul(PI * 5)).mul(0.48))
  const gather = sin(fold)
    .mul(pin)
    .mul(mix(0.014, 0.045, uLuff))
    .mul(uReef)
  const roll = sin(v.mul(PI)).mul(furled.add(sag)).mul(0.065)
  const positionNode = vec3(
    p.x.mul(taper),
    y.add(arch).sub(v.mul(sag).mul(0.046)),
    p.z.sub(belly).add(flutter).add(gather).add(roll),
  )

  // Analytic normal of the displaced sheet, nudged toward +Z (aft). Fit mode divides the
  // across-slope by the row's own x scale, so the narrowing head of a jib does not get the same
  // normal tilt per unit UV as its wide foot. The amplitude follows the *actual* billow, so a
  // slack sheet is flat-lit, and keeps the concept fleet's 0.55 at full billow (0.58 belly).
  const amp = uBelly
    .mul(uCamber)
    .mul(uBillow)
    .mul(0.55 / 0.58)
  const crossSlope = cos(float(PI).mul(u))
    .mul(sin(float(PI).mul(v)))
    .mul(amp)
  const verticalSlope = sin(float(PI).mul(u))
    .mul(cos(float(PI).mul(v)))
    .mul(amp)
    .negate()
  const fitNormal = vec3(crossSlope.div(max(xScale, 0.15)), verticalSlope, 1)
  const legacyNormal = vec3(crossSlope, verticalSlope, 1)
  const localNormal = select(uClothMode.greaterThan(0.5), fitNormal, legacyNormal).normalize()

  // --- Fragment stage ---------------------------------------------------------------------
  const base: Vec3Node = uSailColor
  const stripe: Vec3Node = uStripeColor

  // Prism Lab's toon band, with the key fixed in view space (upper left of the screen). The
  // VIEW dot flips a visible back face toward the eye whether or not the renderer already
  // flipped it, so double-sided cloth never drops to the darkest step.
  const band = floor(
    clamp(dot(flippedNormal(), vec3(-0.42, 0.5, 0.76).normalize()), 0, 1).mul(3.5),
  ).div(3)

  // Four deliberate steps: umber shade, golden canvas, lit parchment, sun-caught top.
  const shade = base.mul(vec3(0.63, 0.56, 0.51))
  const mid = base.mul(vec3(0.85, 0.76, 0.63))
  const lit = base.mul(vec3(1.04, 0.99, 0.89))
  const hot = mix(lit, vec3(1, 0.92, 0.7), 0.35)
  let cloth: Vec3Node = shade
  cloth = mix(cloth, mid, step(0.3, band))
  cloth = mix(cloth, lit, step(0.6, band))
  cloth = mix(cloth, hot, step(0.9, band))

  // Accent bands stay at their palette heights but get crisp cel edges and their own lit/shade
  // steps. Clamp the derivative width: at a grazing view the raw fwidth() of a 5x4 seam grid is
  // wider than the seam and blends the lines into a moire herringbone. A ~2.5 mm cap keeps each
  // panel line crisp while still anti-aliasing at distance.
  const aaY = clamp(fwidth(v), 0.0006, 0.0025)
  const band1 = bandMask(uBandACenter, uBandAWidth, aaY, v)
  const band2 = bandMask(uBandBCenter, uBandBWidth, aaY, v)
  const stripeToned = stripe.mul(mix(0.62, 1.06, band))
  cloth = mix(cloth, stripeToned, clamp(band1.add(band2.mul(0.9)), 0, 1))

  // Brass pinstripes frame each active band. The offset is 25 mm outside the band edge in UV
  // terms, which reproduces the sloop's old 0.375/0.665 pair at its 0.24 band width.
  const pinWidth = 0.004
  const pinEdgeA = uBandAWidth.mul(0.5).add(0.025)
  const pin1 = max(
    inkBand(v.sub(uBandACenter.sub(pinEdgeA)), pinWidth, aaY),
    inkBand(v.sub(uBandACenter.add(pinEdgeA)), pinWidth, aaY),
  ).mul(select(uBandAWidth.greaterThan(0), 1, 0))
  const pinEdgeB = uBandBWidth.mul(0.5).add(0.025)
  const pin2 = max(
    inkBand(v.sub(uBandBCenter.sub(pinEdgeB)), pinWidth, aaY),
    inkBand(v.sub(uBandBCenter.add(pinEdgeB)), pinWidth, aaY),
  ).mul(select(uBandBWidth.greaterThan(0), 1, 0))
  cloth = mix(cloth, GOLD, max(pin1, pin2).mul(0.9))

  // Eight-point compass rose. Everything lives in cloth UVs, including the thread border,
  // so reefing, luffing and switching tack carry the device along without another draw.
  if (opts.windRose) {
    const dx = u.sub(0.5).mul(1.52)
    const dy = v.sub(0.505)
    const radius = dx.mul(dx).add(dy.mul(dy)).sqrt()
    const aa = clamp(fwidth(radius), 0.002, 0.032)
    const disk = inkBand(radius, 0.193, aa)
    const rim = inkBand(radius.sub(0.17), 0.011, aa)
    const point = max(abs(dx), abs(dy)).add(min(abs(dx), abs(dy)).mul(3.3))
    const diagonal = max(abs(dx.add(dy)), abs(dx.sub(dy))).add(
      min(abs(dx.add(dy)), abs(dx.sub(dy))).mul(3.8),
    )
    const star = max(inkBand(point, 0.243, aa.mul(1.5)), inkBand(diagonal, 0.212, aa.mul(1.5)))
    const seal = mix(
      mix(stripeToned.mul(0.46), GOLD, rim),
      mix(GOLD, hot, step(0, dx.mul(dy))),
      star,
    )
    const open = square.mul(smoothstep(0.14, 0.46, uReef))
    cloth = mix(cloth, seal, max(disk, star).mul(open))
    cloth = mix(cloth, INK, inkBand(radius, 0.037, aa).mul(open))
  }
  // Broad gathering beneath the spar, fine ridges and cool shaded folds.
  const foldLight = sin(fold)
    .mul(0.056)
    .add(cos(fold.mul(2)).mul(0.028))
    .mul(float(1).sub(smoothstep(1, 3, fwidth(fold))))
  const shadeEdge = float(1)
    .sub(smoothstep(0, 0.15, v))
    .mul(0.2)
  cloth = cloth.mul(float(1).add(foldLight).sub(shadeEdge))

  // In-surface seams: five horizontal cloth bands and four vertical joins. Ink is kept
  // sub-pixel-safe by fwidth so a distant sail reads as a clean panel grid, not noise.
  const aaX = clamp(fwidth(u), 0.0006, 0.0025)
  const seamH = abs(fract(v.mul(5).add(0.5)).sub(0.5)).div(5)
  const seamV = abs(fract(u.mul(4).add(0.5)).sub(0.5)).div(4)
  const seam = max(inkBand(seamH, 0.0015, aaY), inkBand(seamV, 0.0015, aaX).mul(0.65))
  cloth = mix(cloth, INK, seam.mul(0.32))

  // Hem binding around all four edges, with a thin brass thread inside it. The frame gives the
  // zero-thickness sheet the edge a real sail gets from folded and stitched cloth. Fit mode uses
  // the mesh's true cloth-edge distance (a jib's leech and foot are real edges, not the unit
  // square's missing right side); legacy keeps the old UV-square hem.
  // The square sail's nearest-edge distance is a pyramid, so its fwidth() ridges are not a safe
  // AA width (they produced a herringbone at the diagonals). Use the UV derivative width for
  // both sheets; the jib's real edge distance comes from UV2.y.
  const aaHem = max(aaX, aaY)
  const uvHem = min(min(u, float(1).sub(u)), min(v, float(1).sub(v)))
  const hemDist = select(uClothMode.greaterThan(0.5), hemDistUv2, uvHem)
  const hem = inkBand(hemDist, 0.011, aaHem)
  cloth = mix(cloth, INK, hem.mul(0.85))
  const hemPin = inkBand(hemDist.sub(0.022), 0.0035, aaHem).mul(float(1).sub(hem))
  cloth = mix(cloth, GOLD, hemPin.mul(0.8))

  const cord = inkBand(fract(u.mul(5).add(0.5)).sub(0.5), 0.032, aaX.mul(5))
  const bundle = mix(shade, lit, sin(v.mul(PI)).mul(0.86))
  cloth = mix(cloth, mix(bundle, INK, cord.mul(0.8)), furled)

  // Sun-warmed canvas: keep enough headroom so pirate stripes and pinstripes read richly.
  const albedo = cloth.mul(mix(0.88, 1.02, clamp(uEfficiency, 0, 1)))

  // Toon fill: shadow steps self-light a little so the cloth never turns to mud, while the lit
  // steps rely on the sun. The old drawing-efficiency lift is kept on top.
  const fill = mix(0.2, 0.045, band)
  const emissive = cloth.mul(fill).add(cloth.mul(max(0, uEfficiency.sub(0.78)).mul(0.1)))

  const material = new MeshToonNodeMaterial({ side: DoubleSide })
  material.positionNode = positionNode
  material.normalNode = transformNormalToView(localNormal)
  material.colorNode = albedo
  material.emissiveNode = emissive
  const model = new SailLightingModel()
  material.setupLightingModel = (() => model) as unknown as typeof material.setupLightingModel
  material.setupFog = createSurfaceFog()

  return {
    material,
    uniforms: {
      uTime,
      uFlutterOmega,
      uFlutterAmp,
      uBillow,
      uLuff,
      uReef,
      uEfficiency,
      uBelly,
      uCamber,
      uLuffPin,
      uClothMode,
      uSailColor,
      uStripeColor,
      uBandACenter,
      uBandAWidth,
      uBandBCenter,
      uBandBWidth,
    },
  }
}
