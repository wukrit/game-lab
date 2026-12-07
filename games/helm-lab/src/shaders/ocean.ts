// Port of games/helm-lab/shaders/ocean.gdshader to Three.js r187 TSL.
//
// Helm Lab open-sea surface, drawn as a print-like cel sea rather than a photographic one.
//
// Six Gerstner waves are pushed in from `sim/waves.ts` through `applyWavePayload()`; this
// material owns no wave constants of its own, so the CPU buoyancy sample and the visible crest a
// hull sits in always agree. `uGridOrigin` is the world XZ origin of the snapped ocean patch, so
// `xz0 = uGridOrigin + positionLocal.xz` is a stable world-space wave parameter: moving the patch
// with the ship never makes the surface "swim", because the phase follows the world lattice.
//
// The mesh is a seven-level nested clipmap (see `world/ocean-surface.ts`): 1.25 m cells under the
// hull out to 80 m cells at the 1280 m edge. `uFadeStart`..`uFadeEnd` flatten the displacement
// over the last stretched cells, and the horizon blend below turns everything past ~312 m into
// the fog colour, so the far rings are a flat haze-toned sea rather than a visible rim. Both
// stages take that far-field path as a real `If`: the vertex skips all six Gerstner rows where
// `dispFade` is zero, and the fragment skips the chop, the detail waves, the island seabed and
// the foam/glitter past 320 m, where the surface is one flat haze tone. Ocean uses no `fwidth()`,
// so the non-uniform branches are WGSL- and GLSL-safe.
//
// Cel treatment (Prism Toon informed): the fragment stage quantises the sea into a hard ramp of
// shadow / marine / teal / pale-teal bands from the wave normal and crest height, then quantises
// the Fresnel sky mix into steps of its own. Whitecaps, surf rings and the wake all read as flat
// white shapes with a dark navy ink stroke around their edge (the toon rim, not a texture). Every
// cluster fades with distance so the open sea flattens into the fog instead of speckling: the far
// rings are deliberately a calm, single-toned band under the islands and the horizon.
//
// Waves 0..2 are the long swells: their displacement AND their analytical partial sums are
// accumulated in the vertex stage, so the fragment stage does not redo the expensive sin/cos for
// them. Waves 3..5 are short chop: the vertex displaces them, and the fragment rebuilds their
// normal analytically from `vWorldXz` so the short wavelengths get crisp band edges without the
// coarse vertex grid aliasing them. Three even shorter detail waves (`uD0`..`uD2`) are
// fragment-only slope perturbations: Q = 0, so they glitter in the sun lane without tilting the
// cel band normal. Detail tilt is distance-damped so it cannot shimmer on the far cells.
//
// Every clock in here is a uniform: the file must not contain a numeric literal multiplying
// `uTime`, because the sim wraps the clock every WAVE_LOOP_PERIOD and the frequencies have to
// stay integer harmonics of TAU / 120 s (mottle = harmonic 2, foam = harmonic 21, the surf clock
// is wave 0's own harmonic 23).
//
// Water has no usable screen/depth texture on WebGL2, so the water light transport is all
// analytic ALU: a true Schlick Fresnel against an analytic horizon/zenith sky (plus a warm
// sun-azimuth band), a toon SSS rim on the crests, Gerstner-Jacobian whitecaps shaped by one
// low-frequency noise sample, and sun glitter routed through the emissive channel rather than a
// second specular lobe. Whitecaps are a crest/steepness mask, never a depth intersection.
//
// Lighting is `MeshToonNodeMaterial` with a custom, un-darkened Lambert model. Three's
// DirectionalLight hands the shader radiance (`color * intensity`), not Godot's pi-scaled
// LIGHT_COLOR, so `lightColor * ndl * albedo` is exactly `ocean.gdshader`'s sunlit water (the
// same convention as `CelLightingModel`). The sea owns its own hard colour ramp, so the toon
// gradient map is unused; the material normal is the fragment-computed band normal.
//
// Coastal shoals are analytic too: the seabed function mirrors `sim/seabed.ts` from the six
// packed islands (bent coastlines included) plus one shoal, and feeds the Beer-Lambert turquoise
// tint and the swell-locked surf rings. The turquoise apron is posted in three hard depth steps
// so a bar reads like a chart contour before the depth alarm does. Open ocean leaves both counts
// at zero, so the whole block costs one comparison.
//
// Colour: Three.js works in linear-sRGB natively, so `new Color('#hex')` is already the linear
// value `lab_color.gdshaderinc` had to precompute on the CPU. There is no `lab_engine_inverse()`
// round trip and no `u_colors_are_linear` branch: the material writes linear colour and the
// renderer owns the output transform.

import {
  abs,
  atan,
  cameraPosition,
  clamp,
  cos,
  cross,
  diffuseColor,
  dot,
  Fn,
  float,
  floor,
  fract,
  If,
  length,
  max,
  min,
  mix,
  normalView,
  positionGeometry,
  positionLocal,
  positionWorld,
  pow,
  reflect,
  select,
  sin,
  smoothstep,
  step,
  struct,
  transformNormalToView,
  uniform,
  varying,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import {
  Color,
  type LightingContext,
  LightingModel,
  type LightingModelDirectInput,
  MeshToonNodeMaterial,
  type Node,
  type NodeBuilder,
  Vector2,
  Vector3,
  Vector4,
} from 'three/webgpu'
import type { IslandSpec, ShoalSpec } from '../sim/types.ts'
import type { WaveShaderPayload } from '../sim/waves.ts'
import { applyLinearDepthFog, createFogUniforms, FOG_COLOR_HEX, FOG_LIGHT_ENERGY } from './fog.ts'

// --- Constants shared with the Godot material ------------------------------------------------

/** Godot `u_fade_start`: radial band where the vertex displacement starts flattening. */
const FADE_START = 160
/** Godot `u_fade_end`: radial band where the vertex displacement is fully flat. */
const FADE_END = 310
/** `Seabed.DEEP_DEPTH` in `sim/seabed.ts`: open-ocean water depth in metres. */
const DEEP_DEPTH = 24
/** `Seabed.ISLAND_ROCK_RATIO`: solid rock core radius as a fraction of the island radius. */
const ISLAND_ROCK_RATIO = 0.8
/** The six island slots the fragment stage can stream. */
const ISLE_SLOTS = 6

/** Sun direction from `view.gd` (`Vector3(70, 46, 52).normalized()`). */
const SUN_DIR = new Vector3(0.7098, 0.4664, 0.5272)

/** Cel sea stops (`ocean_surface.gd`): shadow, deep marine, teal, pale sun-facing crest. */
const SHADOW_COLOR = '#06294a'
const DEEP_COLOR = '#0a4a72'
const SHALLOW_COLOR = '#1396a8'
const HIGHLIGHT_COLOR = '#78dfe0'
/** Whitecap body (`#eefaff`). */
const FOAM_COLOR = '#eefaff'
/** Navy ink stroke around every foam shape (`#041a2e`). */
const INK_COLOR = '#041a2e'
/** Beer-Lambert reef turquoise (`ocean_surface.gd` `TURQUOISE_COLOR`, `#18c8c4`). */
const TURQUOISE_COLOR = '#18c8c4'
/**
 * Horizon stop for the analytic sky and the far-field sea. It is the scene fog colour at Godot's
 * `fog_light_energy` (0.78), exactly what `fog.ts` hands every other Helm Lab surface, so the
 * haze-toned far rings and the fogged sky meet without a dark seam.
 */
const HORIZON_COLOR = FOG_COLOR_HEX
/** Analytic sky zenith stop. */
const ZENITH_COLOR = '#2e70b8'
/** Sun tint for the horizon lane and glitter. */
const SUN_COLOR = '#fff1d4'

/** A TSL scalar node. */
type FloatNode = Node<'float'>
/** A TSL 2-vector node. */
type Vec2Node = Node<'vec2'>
/** A TSL RGB node. */
type Vec3Node = Node<'vec3'>
/** A TSL 4-vector node. */
type Vec4Node = Node<'vec4'>
/** A scalar uniform: a float node whose `.value` the caller writes each tick. */
export type FloatUniform = FloatNode & { value: number }
/** A 2-vector uniform. */
export type Vec2Uniform = Vec2Node & { value: Vector2 }
/** A 3-vector uniform. */
export type Vec3Uniform = Vec3Node & { value: Vector3 }
/** A 4-vector uniform. */
export type Vec4Uniform = Vec4Node & { value: Vector4 }

/** The six Gerstner rows, in slot order. */
type WaveTuple = readonly [
  Vec4Uniform,
  Vec4Uniform,
  Vec4Uniform,
  Vec4Uniform,
  Vec4Uniform,
  Vec4Uniform,
]

/** A linear-sRGB palette uniform: `new Color('#hex')` is already linear in Three. */
function linearColor(hex: string | number): Vec3Uniform {
  const c = new Color(hex)
  return uniform(new Vector3(c.r, c.g, c.b))
}

/** A linear-sRGB uniform already scaled by a light energy (the fogged horizon). */
function scaledLinearColor(hex: string | number, scale: number): Vec3Uniform {
  const c = new Color(hex)
  return uniform(new Vector3(c.r, c.g, c.b).multiplyScalar(scale))
}

/** The vertex stage's swell result: Gerstner displacement plus the waves 0..2 partial sums. */
const SwellField = struct(
  {
    disp: 'vec3',
    sxx: 'float',
    cx: 'float',
    sxz: 'float',
    cz: 'float',
    szz: 'float',
  },
  'OceanSwell',
)

/** The fragment stage's result: cel albedo, world-space band normal and sun glitter. */
const OceanSurface = struct({ color: 'vec3', normal: 'vec3', emissive: 'vec3' }, 'OceanSurface')

/**
 * Ocean lighting: un-darkened Lambert plus full hemisphere ambient.
 *
 * Godot's `ocean.gdshader` uses the stock `light()` (`LIGHT_COLOR * NdotL / PI`) with its
 * pi-scaled DirectionalLight, so the visible sun term is `color * energy * NdotL`. Three's
 * `lightColor` is already radiance (no `* PI`), so dividing by PI here would darken the sea by
 * ~3x against the `CelLightingModel` hull; `lightColor * ndl * albedo` is the same quantity
 * Godot renders. The direct term arrives pre-shadowed, so the sun shadow still lands on the
 * water, and the glitter rides `emissiveNode` instead of a second specular lobe.
 */
class OceanLightingModel extends LightingModel {
  override direct({ lightDirection, lightColor, reflectedLight }: LightingModelDirectInput): void {
    const toLight = lightDirection as Vec3Node
    const sun = lightColor as Vec3Node
    const directDiffuse = reflectedLight.directDiffuse as Vec3Node
    const ndl = clamp(dot(normalView, toLight), 0, 1)
    directDiffuse.addAssign(sun.mul(ndl).mul(diffuseColor.rgb))
  }

  override indirect(builder: NodeBuilder): void {
    const context = builder.context as LightingContext
    const irradiance = context.irradiance as Vec3Node
    const ambientOcclusion = context.ambientOcclusion as FloatNode
    const indirectDiffuse = context.reflectedLight.indirectDiffuse as Vec3Node
    indirectDiffuse.addAssign(irradiance.mul(diffuseColor.rgb).mul(ambientOcclusion))
  }
}

/** The three partial sums of one wave (and their z/z cross term). */
interface SwellSums {
  sxx: FloatNode
  cx: FloatNode
  sxz: FloatNode
  cz: FloatNode
  szz: FloatNode
}

/** One wave's sin/cos and its Gerstner displacement. */
interface WaveTerms extends SwellSums {
  theta: FloatNode
  st: FloatNode
  ct: FloatNode
  disp: Vec3Node
}

/**
 * Gerstner displacement of one wave plus the sin/cos the derivative sums need:
 *   P = (x0 + Q A Dx cos T, A sin T, z0 + Q A Dz cos T),  T = k dot(D, xz0) - omega t
 *
 * `dirK` packs `(dx, dz, k, omega)` and `ampQ` packs `(A, Q, 0, 0)`, the TSL layout
 * `applyWavePayload` writes.
 */
function waveTerms(dirK: Vec4Node, ampQ: Vec4Node, xz: Vec2Node, t: FloatNode): WaveTerms {
  const theta = dirK.z.mul(dot(dirK.xy, xz)).sub(dirK.w.mul(t))
  const st = sin(theta)
  const ct = cos(theta)
  // Q A per axis; Q = 0 makes the detail waves pure slope tilt.
  const qa = ampQ.y.mul(ampQ.x)
  const disp = vec3(qa.mul(dirK.x).mul(ct), ampQ.x.mul(st), qa.mul(dirK.y).mul(ct))
  return { theta, st, ct, disp, ...swellSumsOf(dirK, ampQ, st, ct, float(1)) }
}

/** One wave's dP/dx0 and dP/dz0 partial sums, scaled by the displacement fade. */
function swellSumsOf(
  dirK: Vec4Node,
  ampQ: Vec4Node,
  st: FloatNode,
  ct: FloatNode,
  scale: FloatNode,
): SwellSums {
  const qak = ampQ.y.mul(ampQ.x).mul(dirK.z).mul(scale)
  const ak = ampQ.x.mul(dirK.z).mul(scale)
  return {
    sxx: qak.mul(dirK.x).mul(dirK.x).mul(st),
    cx: ak.mul(dirK.x).mul(ct),
    sxz: qak.mul(dirK.x).mul(dirK.y).mul(st),
    cz: ak.mul(dirK.y).mul(ct),
    szz: qak.mul(dirK.y).mul(dirK.y).mul(st),
  }
}

/** Sum two partial-sum sets component by component. */
function addSums(a: SwellSums, b: SwellSums): SwellSums {
  return {
    sxx: a.sxx.add(b.sxx),
    cx: a.cx.add(b.cx),
    sxz: a.sxz.add(b.sxz),
    cz: a.cz.add(b.cz),
    szz: a.szz.add(b.szz),
  }
}

/** Multiply a partial-sum set by a scalar (the displacement fade). */
function scaleSums(s: SwellSums, k: FloatNode): SwellSums {
  return {
    sxx: s.sxx.mul(k),
    cx: s.cx.mul(k),
    sxz: s.sxz.mul(k),
    cz: s.cz.mul(k),
    szz: s.szz.mul(k),
  }
}

/** Cheap texture-free value hash for the whitecap breakup. */
function hash21(p: Vec2Node): FloatNode {
  const q = fract(p.mul(vec2(123.34, 456.21)))
  const summed = q.add(dot(q, q.add(45.32)))
  return fract(summed.x.mul(summed.y))
}

/** One-octave value noise in the same shape as the Godot `vnoise()`. */
function vnoise(p: Vec2Node): FloatNode {
  const i = floor(p)
  const f = fract(p)
  const u = f.mul(f).mul(float(3).sub(f.mul(2)))
  const a = hash21(i)
  const b = hash21(i.add(vec2(1, 0)))
  const c = hash21(i.add(vec2(0, 1)))
  const d = hash21(i.add(vec2(1, 1)))
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y)
}

/** Reactive uniforms of the ocean material. */
export interface OceanUniforms {
  /** Wrapped 120 s sim clock. */
  uTime: FloatUniform
  /** World XZ origin of the snapped ocean patch. */
  uGridOrigin: Vec2Uniform
  /** Wave 0 row: `(dx, dz, k, omega)`. */
  uW0A: Vec4Uniform
  /** Wave 0 row: `(A, Q, 0, 0)`. */
  uW0B: Vec4Uniform
  /** Wave 1 row: `(dx, dz, k, omega)`. */
  uW1A: Vec4Uniform
  /** Wave 1 row: `(A, Q, 0, 0)`. */
  uW1B: Vec4Uniform
  /** Wave 2 row: `(dx, dz, k, omega)`. */
  uW2A: Vec4Uniform
  /** Wave 2 row: `(A, Q, 0, 0)`. */
  uW2B: Vec4Uniform
  /** Wave 3 row: `(dx, dz, k, omega)`. */
  uW3A: Vec4Uniform
  /** Wave 3 row: `(A, Q, 0, 0)`. */
  uW3B: Vec4Uniform
  /** Wave 4 row: `(dx, dz, k, omega)`. */
  uW4A: Vec4Uniform
  /** Wave 4 row: `(A, Q, 0, 0)`. */
  uW4B: Vec4Uniform
  /** Wave 5 row: `(dx, dz, k, omega)`. */
  uW5A: Vec4Uniform
  /** Wave 5 row: `(A, Q, 0, 0)`. */
  uW5B: Vec4Uniform
  /** Detail wave 0: `(dx, dz, k, slope)`. */
  uD0: Vec4Uniform
  /** Detail wave 1: `(dx, dz, k, slope)`. */
  uD1: Vec4Uniform
  /** Detail wave 2: `(dx, dz, k, slope)`. */
  uD2: Vec4Uniform
  /** Detail angular frequencies `(omega0, omega1, omega2)`. */
  uDetailOmega: Vec3Uniform
  /** Mottle angular frequency (harmonic 2 of TAU / 120 s). */
  uMottleOmega: FloatUniform
  /** Foam drift angular frequency (harmonic 21 of TAU / 120 s). */
  uFoamOmega: FloatUniform
  /** Sun direction (sea toward sun), matching the scene DirectionalLight. */
  uSunDir: Vec3Uniform
  /** Whitecap gate from the sea state: nearly closed calm, > 1 in a squall. */
  uFoamGate: FloatUniform
  /** Radial band where the vertex displacement starts flattening. */
  uFadeStart: FloatUniform
  /** Radial band where the vertex displacement is fully flat. */
  uFadeEnd: FloatUniform
  /** Navy ink stroke around every foam shape. */
  uInk: Vec3Uniform
  /** Cool water shadow. */
  uShadow: Vec3Uniform
  /** Deep marine water. */
  uDeep: Vec3Uniform
  /** Teal water. */
  uShallow: Vec3Uniform
  /** Pale sun-facing crest. */
  uHighlight: Vec3Uniform
  /** Whitecap body. */
  uFoam: Vec3Uniform
  /** Analytic sky horizon stop (matches the scene fog). */
  uHorizon: Vec3Uniform
  /** Analytic sky zenith stop. */
  uZenith: Vec3Uniform
  /** Sun tint for the horizon lane and glitter. */
  uSun: Vec3Uniform
  /** Beer-Lambert reef turquoise. */
  uTurquoise: Vec3Uniform
  /** Six island seabed slots: `(cx, cz, rock radius, shoal radius)`. */
  uIsle: WaveTuple
  /** Six island coastline harmonics (orders 2..5 amplitudes). */
  uIsleAmp: WaveTuple
  /** Six island coastline harmonics (orders 2..5 phases). */
  uIslePh: WaveTuple
  /** Number of packed island slots (0..6). */
  uIsleCount: FloatUniform
  /** First shoal: `(cx, cz, crest radius, outer radius)`. */
  uShoal: Vec4Uniform
  /** First shoal crest depth in metres. */
  uShoalDepth: FloatUniform
  /** Number of packed shoals (0..1). */
  uShoalCount: FloatUniform
  /** Surf clock wavenumber: wave 0's own k (harmonic 23). */
  uSurfK: FloatUniform
  /** Surf clock angular frequency: wave 0's own omega (harmonic 23). */
  uSurfOmega: FloatUniform
}

export interface OceanMaterial {
  material: MeshToonNodeMaterial
  uniforms: OceanUniforms
  /** Push one `buildWaveShaderPayload()` result into the six swell rows and the detail waves. */
  applyWavePayload(payload: WaveShaderPayload): void
  /**
   * Pack the coastal seabed: up to six islands plus the first shoal. With `center`, the six
   * islands whose aprons sit nearest that world XZ are chosen (the Godot streaming rule);
   * without it the first six are used in scenario order.
   */
  applyCoastalSpecs(
    islands: readonly IslandSpec[],
    shoals: readonly ShoalSpec[],
    center?: { x: number; z: number },
  ): void
}

/**
 * Build the ocean surface material.
 *
 * A `MeshToonNodeMaterial` with the ocean's own un-darkened Lambert lighting model: the cel ramp
 * lives entirely in `colorNode`, the sun glitter in `emissiveNode`, and the band normal is handed
 * to the model through `normalNode`, so the ramp, the Fresnel and the scene lights all agree.
 * Sun and hemisphere light only supply `lightColor * albedo`, exactly Godot's sorted water.
 */
export function createOceanMaterial(): OceanMaterial {
  const uTime = uniform(0)
  const uGridOrigin = uniform(new Vector2(0, 0))
  const uW0A = uniform(new Vector4(0.860162, 0.510021, 0.147837, 1.204277))
  const uW1A = uniform(new Vector4(0.927184, 0.374607, 0.188918, 1.361357))
  const uW2A = uniform(new Vector4(0.766044, 0.642788, 0.235031, 1.518436))
  const uW3A = uniform(new Vector4(-0.348957, 0.937139, 0.304338, 1.727876))
  const uW4A = uniform(new Vector4(0.990268, 0.139173, 0.403548, 1.989675))
  const uW5A = uniform(new Vector4(0.451232, -0.892407, 0.541045, 2.303835))
  // `(A, Q, 0, 0)`: the sim's default 6-wave JONSWAP table at sea state 1.0, so a bare preview
  // still looks like the ocean before `applyWavePayload()` pushes the live sea state.
  const uW0B = uniform(new Vector4(0.4, 1.4, 0, 0))
  const uW1B = uniform(new Vector4(0.26, 1.3, 0, 0))
  const uW2B = uniform(new Vector4(0.18, 1.2, 0, 0))
  const uW3B = uniform(new Vector4(0.12, 1.1, 0, 0))
  const uW4B = uniform(new Vector4(0.08, 1.0, 0, 0))
  const uW5B = uniform(new Vector4(0.05, 0.9, 0, 0))
  const uD0 = uniform(new Vector4(0.891007, 0.45399, 0.8764, 0.045))
  const uD1 = uniform(new Vector4(0.99863, -0.052336, 1.4088, 0.04))
  const uD2 = uniform(new Vector4(0.766044, 0.642788, 2.2136, 0.035))
  const uDetailOmega = uniform(new Vector3(2.932153, 3.717551, 4.65993))
  const uMottleOmega = uniform(0.10472)
  const uFoamOmega = uniform(1.099557)
  const uSunDir = uniform(SUN_DIR.clone())
  const uFoamGate = uniform(0.65)
  const uFadeStart = uniform(FADE_START)
  const uFadeEnd = uniform(FADE_END)

  const uInk = linearColor(INK_COLOR)
  const uShadow = linearColor(SHADOW_COLOR)
  const uDeep = linearColor(DEEP_COLOR)
  const uShallow = linearColor(SHALLOW_COLOR)
  const uHighlight = linearColor(HIGHLIGHT_COLOR)
  const uFoam = linearColor(FOAM_COLOR)
  const uHorizon = scaledLinearColor(HORIZON_COLOR, FOG_LIGHT_ENERGY)
  const uZenith = linearColor(ZENITH_COLOR)
  const uSun = linearColor(SUN_COLOR)
  const uTurquoise = linearColor(TURQUOISE_COLOR)

  // Named slots, not arrays: the Godot shader keeps them as separate vec4s and the streaming
  // path below writes them one slot at a time.
  const isle = [
    uniform(new Vector4()),
    uniform(new Vector4()),
    uniform(new Vector4()),
    uniform(new Vector4()),
    uniform(new Vector4()),
    uniform(new Vector4()),
  ] as const
  const isleAmp = [
    uniform(new Vector4()),
    uniform(new Vector4()),
    uniform(new Vector4()),
    uniform(new Vector4()),
    uniform(new Vector4()),
    uniform(new Vector4()),
  ] as const
  const islePhase = [
    uniform(new Vector4()),
    uniform(new Vector4()),
    uniform(new Vector4()),
    uniform(new Vector4()),
    uniform(new Vector4()),
    uniform(new Vector4()),
  ] as const
  const isleSlots = [
    { spec: isle[0], amp: isleAmp[0], phase: islePhase[0] },
    { spec: isle[1], amp: isleAmp[1], phase: islePhase[1] },
    { spec: isle[2], amp: isleAmp[2], phase: islePhase[2] },
    { spec: isle[3], amp: isleAmp[3], phase: islePhase[3] },
    { spec: isle[4], amp: isleAmp[4], phase: islePhase[4] },
    { spec: isle[5], amp: isleAmp[5], phase: islePhase[5] },
  ] as const
  const uIsleCount = uniform(0)
  const uShoal = uniform(new Vector4())
  const uShoalDepth = uniform(DEEP_DEPTH)
  const uShoalCount = uniform(0)
  const uSurfK = uniform(0.147837)
  const uSurfOmega = uniform(1.204277)

  // Depth of the charted seabed at a world XZ, plus the signed distance to the nearest island
  // shore (1e9 when there is no island at all), exactly `sim/seabed.ts` `depthAt()` plus the
  // waterline the surf rings need. Each island measures its distance along the bent coastline:
  // the radius is divided by the shore factor for this bearing, and points beyond the widest lobe
  // skip the trigonometry. A `Fn` call is a deferred node, so the body (and every `If` in it) runs
  // while the fragment stage is built and the statements land in the shader.
  const evalSeabedDepth = Fn(([xz]: [Vec2Node]) => {
    const depth = float(DEEP_DEPTH).toVar('oceanDepth')
    const shore = float(1e9).toVar('oceanShore')

    const isleSeabed = (slot: number): void => {
      const entry = isleSlots[slot]
      if (entry === undefined) return
      const spec = entry.spec
      const amp = entry.amp
      const ph = entry.phase
      const d = xz.sub(spec.xy)
      const r = length(d)
      const reach = spec.w.mul(amp.x.add(amp.y).add(amp.z).add(amp.w).add(1))
      If(r.greaterThan(reach), () => {
        depth.assign(min(depth, DEEP_DEPTH))
        shore.assign(min(shore, r.sub(spec.z)))
      }).Else(() => {
        If(r.lessThan(0.01), () => {
          depth.assign(0)
          shore.assign(min(shore, spec.z.negate()))
        }).Else(() => {
          const a = atan(d.y, d.x)
          const f = float(1)
            .add(amp.x.mul(sin(a.mul(2).add(ph.x))))
            .add(amp.y.mul(sin(a.mul(3).add(ph.y))))
            .add(amp.z.mul(sin(a.mul(4).add(ph.z))))
            .add(amp.w.mul(sin(a.mul(5).add(ph.w))))
          const rn = r.div(f)
          depth.assign(min(depth, smoothstep(spec.z, spec.w, rn).mul(DEEP_DEPTH)))
          shore.assign(min(shore, rn.sub(spec.z).mul(f)))
        })
      })
    }

    // Only slots below the pushed count are touched, so an unused zeroed vec4 can never feed
    // `smoothstep` an equal edge pair. The count is a uniform, so open ocean skips the block.
    If(uIsleCount.greaterThan(0), () => isleSeabed(0))
    If(uIsleCount.greaterThan(1), () => isleSeabed(1))
    If(uIsleCount.greaterThan(2), () => isleSeabed(2))
    If(uIsleCount.greaterThan(3), () => isleSeabed(3))
    If(uIsleCount.greaterThan(4), () => isleSeabed(4))
    If(uIsleCount.greaterThan(5), () => isleSeabed(5))

    If(uShoalCount.greaterThan(0), () => {
      const shoalD = length(xz.sub(uShoal.xy))
      depth.assign(min(depth, mix(uShoalDepth, DEEP_DEPTH, smoothstep(uShoal.z, uShoal.w, shoalD))))
    })

    return vec2(max(depth, 0), shore)
  })

  // --- Vertex stage -----------------------------------------------------------------------
  // The phase follows the *undisplaced* lattice position, exactly Godot's VERTEX.xz, so moving
  // the snapped patch never slides the waves.
  const p: Vec3Node = positionGeometry
  const xz0 = uGridOrigin.add(p.xz)
  // Radial fade of the displacement: the 20 m outer cells must not alias the short chop, and the
  // mesh edge has to arrive flat so it can dissolve into the fog with no rim.
  const dispFade = float(1).sub(smoothstep(uFadeStart, uFadeEnd, length(p.xz)))

  // Real branch (Godot O1): the far clipmap rings are already flat, so their six Gerstner rows
  // are pure waste. `Fn` defers this statement body into the vertex stage, where `If` opens a
  // WGSL/GLSL `if` around all six sin/cos pairs; the flat rings pay only the fade comparison.
  const computeSwell = Fn(() => {
    const disp = vec3(0).toVar('oceanDisp')
    const sxx = float(0).toVar('oceanSxx')
    const cx = float(0).toVar('oceanCx')
    const sxz = float(0).toVar('oceanSxz')
    const cz = float(0).toVar('oceanCz')
    const szz = float(0).toVar('oceanSzz')

    If(dispFade.greaterThan(0.0005), () => {
      const w0 = waveTerms(uW0A, uW0B, xz0, uTime)
      const w1 = waveTerms(uW1A, uW1B, xz0, uTime)
      const w2 = waveTerms(uW2A, uW2B, xz0, uTime)
      const w3 = waveTerms(uW3A, uW3B, xz0, uTime)
      const w4 = waveTerms(uW4A, uW4B, xz0, uTime)
      const w5 = waveTerms(uW5A, uW5B, xz0, uTime)

      disp.assign(
        w0.disp.add(w1.disp).add(w2.disp).add(w3.disp).add(w4.disp).add(w5.disp).mul(dispFade),
      )
      // Waves 0..2 carry their analytical partial sums; 3..5 rebuild theirs per fragment.
      const longSums = scaleSums(addSums(addSums(w0, w1), w2), dispFade)
      sxx.assign(longSums.sxx)
      cx.assign(longSums.cx)
      sxz.assign(longSums.sxz)
      cz.assign(longSums.cz)
      szz.assign(longSums.szz)
    })

    return SwellField(disp, sxx, cx, sxz, cz, szz)
  })
  const swell = computeSwell()
  const swellDisp = swell.get('disp') as Vec3Node
  const swellSxx = swell.get('sxx') as FloatNode
  const swellCx = swell.get('cx') as FloatNode
  const swellSxz = swell.get('sxz') as FloatNode
  const swellCz = swell.get('cz') as FloatNode
  const swellSzz = swell.get('szz') as FloatNode

  const vWorldXz = varying(xz0, 'vOceanWorldXz')
  const vWaveY = varying(swellDisp.y, 'vOceanWaveY')
  const vSw = varying(vec4(swellSxx, swellCx, swellSxz, swellCz), 'vOceanSw')
  const vSwZz = varying(swellSzz, 'vOceanSwZz')
  const vDispFade = varying(dispFade, 'vOceanDispFade')

  // --- Fragment stage ---------------------------------------------------------------------
  // Distance from the patch centre (the patch snaps to the ship), as a max-norm so the fade ring
  // stays parallel to the square edge. Every cel cluster fades out over this band so band edges
  // and ink strokes cannot break into moire on the far rings.
  const edgeDist = max(abs(vWorldXz.x.sub(uGridOrigin.x)), abs(vWorldXz.y.sub(uGridOrigin.y)))
  const bandFade = float(1).sub(smoothstep(100, 240, edgeDist))
  const detailFade = float(1).sub(smoothstep(110, 270, edgeDist))

  // Real branch (Godot O1 + O7): past ~320 m the sea is one flat haze tone. `Fn` defers the whole
  // long path into the fragment stage, where `If` skips the three fragment chop waves, the three
  // detail waves, the six island `atan` seams, the value noise, and the Fresnel/SSS/glitter ALU.
  // `ocean.ts` calls no `fwidth()`, so this non-uniform branch is WGSL- and GLSL-safe.
  const computeSurface = Fn(() => {
    const colorOut = vec3(0).toVar('oceanColor')
    const normalOut = vec3(0, 1, 0).toVar('oceanNormal')
    const emissiveOut = vec3(0).toVar('oceanEmissive')

    If(edgeDist.lessThan(320), () => {
      // Rebuild waves 3..5 here so their short wavelengths get crisp normals. The long-swell
      // partial sums ride in from the vertex stage; this stage starts from them and adds the
      // short chop, exactly as the vertex stage did, so the normal and displacement agree.
      // The fragment stage evaluates waves 3..5 itself, at the interpolated world XZ, so the
      // short chop keeps crisp band contours instead of inheriting the clipmap's vertex spacing.
      const w3f = waveTerms(uW3A, uW3B, vWorldXz, uTime)
      const w4f = waveTerms(uW4A, uW4B, vWorldXz, uTime)
      const w5f = waveTerms(uW5A, uW5B, vWorldXz, uTime)
      const shortSums = scaleSums(addSums(addSums(w3f, w4f), w5f), vDispFade)
      const sxx = (vSw.x as FloatNode).add(shortSums.sxx)
      const sxz = (vSw.z as FloatNode).add(shortSums.sxz)
      const szz = (vSwZz as FloatNode).add(shortSums.szz)
      let cx = (vSw.y as FloatNode).add(shortSums.cx)
      let cz = (vSw.w as FloatNode).add(shortSums.cz)

      // Exact Gerstner Jacobian of the swell compression, BEFORE the slope-only detail waves:
      // whitecaps mark water that is being squeezed, not merely water that is high.
      const jacobian = float(1).sub(sxx).mul(float(1).sub(szz)).sub(sxz.mul(sxz))

      // Band normal: the six physical waves only. The three detail waves below are 5-10 m slopes
      // meant for sky sparkle; letting them drive the colour ramp would speckle the cel bands at
      // walking distance.
      const bandTx = vec3(float(1).sub(sxx), cx, sxz.negate())
      const bandTz = vec3(sxz.negate(), cz, float(1).sub(szz))
      const bandN = cross(bandTz, bandTx).normalize()

      // Detail waves: pure slope tilt (Q = 0), damped where the vertex displacement faded and damped
      // again with distance so the near-field facets do not sparkle at the horizon.
      const detailGain = mix(0.35, 1, vDispFade).mul(mix(0.25, 1, detailFade))
      const theta0 = uD0.z.mul(dot(uD0.xy, vWorldXz)).sub(uDetailOmega.x.mul(uTime))
      const c0 = uD0.w.mul(cos(theta0)).mul(detailGain)
      cx = cx.add(c0.mul(uD0.x))
      cz = cz.add(c0.mul(uD0.y))
      const theta1 = uD1.z.mul(dot(uD1.xy, vWorldXz)).sub(uDetailOmega.y.mul(uTime))
      const c1 = uD1.w.mul(cos(theta1)).mul(detailGain)
      cx = cx.add(c1.mul(uD1.x))
      cz = cz.add(c1.mul(uD1.y))
      const theta2 = uD2.z.mul(dot(uD2.xy, vWorldXz)).sub(uDetailOmega.z.mul(uTime))
      const c2 = uD2.w.mul(cos(theta2)).mul(detailGain)
      cx = cx.add(c2.mul(uD2.x))
      cz = cz.add(c2.mul(uD2.y))

      const tx = vec3(float(1).sub(sxx), cx, sxz.negate())
      const tz = vec3(sxz.negate(), cz, float(1).sub(szz))
      // cross(tz, tx) is +Y for a flat surface, so the normal cannot come out inverted.
      const worldN = cross(tz, tx).normalize()

      // World-space eye vector, surface -> camera.
      const worldE = cameraPosition.sub(positionWorld).normalize()

      // True Schlick Fresnel: 2% head-on, total at grazing incidence, so the horizon silvers up.
      // Measured against the six-wave body as well so the stepped contours stay swell-scale.
      const ndote = clamp(dot(bandN, worldE), 0, 1)
      const fresnel = float(0.02).add(pow(float(1).sub(ndote), 5).mul(0.98))

      // --- Cel water ramp ---------------------------------------------------------------------
      // `facing` removes the sun's resting elevation so a FLAT sea sits mid-ramp and the small
      // Gerstner slopes alone drive the band edges. Crest height then biases the ramp, so a trough
      // reads cold and a crest catches the pale teal; the slow mottle only bends the contour.
      const facing = clamp(float(0.5).add(dot(bandN, uSunDir).sub(uSunDir.y).mul(3.2)), 0, 1)
      const height = clamp(float(0.5).add(vWaveY.mul(0.6)), 0, 1)
      const mottle = float(0.5).add(
        float(0.5).mul(
          sin(vWorldXz.x.mul(0.21).add(vWorldXz.y.mul(0.17)).add(uTime.mul(uMottleOmega))),
        ),
      )
      const tone = clamp(facing.mul(0.6).add(height.mul(0.4)).add(mottle.sub(0.5).mul(0.08)), 0, 1)
      // Three AND A HALF: `floor(x * 3.5) / 3.0` posts 0, 1/3, 2/3 and 1, the same hard ramp shape
      // Prism Toon's `floor(ndotv * 3.5) / 3.0` material uses.
      const band = floor(tone.mul(3.5).add(0.001)).div(3)
      let base: Vec3Node = mix(uShadow, uDeep, step(0.3, band))
      base = mix(base, uShallow, step(0.63, band))
      base = mix(base, uHighlight, step(0.96, band))

      // A heavier sea is colder: the whitecap gate doubles as the storm weight, so a squall pulls the
      // whole ramp one step toward the cool shadow instead of only adding foam.
      const storm = smoothstep(0.75, 1.25, uFoamGate)
      base = mix(base, uShadow, storm.mul(0.22))
      // Far water flattens to one marine tone before the fog band takes over.
      const farFlat = mix(mix(uDeep, uShallow, 0.35), uShadow, storm.mul(0.22))
      base = mix(farFlat, base, bandFade)

      // Analytic sky reflection in hard steps too: horizon -> zenith is three flat values, with a
      // warm band on the sun's azimuth so the reflected light still has a compass direction. The sky
      // band uses the wave-body normal (clean contours); only the glitter below uses the
      // detail-tilted normal, so sparkle never repaints the cel bands.
      const reflBand = reflect(worldE.negate(), bandN)
      const skyT = clamp(max(reflBand.y, 0), 0, 1)
      const skyStep = floor(pow(skyT, 0.55).mul(3).add(0.001)).div(3)
      let skyRefl: Vec3Node = mix(uHorizon, uZenith, skyStep)
      const reflFlat = vec3(reflBand.x, 0, reflBand.z).add(vec3(0.0001)).normalize()
      const sunFlat = vec3(uSunDir.x, 0, uSunDir.z).normalize()
      const sunLane = smoothstep(0.55, 0.62, dot(reflFlat, sunFlat))
      skyRefl = skyRefl.add(uSun.mul(sunLane).mul(float(1).sub(skyT)).mul(0.16))
      const fresnelBand = floor(clamp(fresnel.mul(1.6), 0, 1).mul(3).add(0.001)).div(3)
      let water: Vec3Node = mix(base, skyRefl, fresnelBand.mul(0.85))

      // Toon crest rim instead of a soft SSS gradient: only the thin high water that faces the eye
      // away from the light gets a pale teal cap. Distance-faded so it cannot sparkle far out.
      const lTilt = uSunDir.add(bandN.mul(0.4)).normalize()
      const sssHi = step(0.6, max(dot(worldE, lTilt.negate()), 0))
        .mul(step(0.15, vWaveY))
        .mul(float(1).sub(fresnel))
      water = mix(water, uHighlight, sssHi.mul(0.3).mul(bandFade))

      // --- Coastal seabed ---------------------------------------------------------------------
      // The same depth `sim/seabed.ts` hands the grounding tier, so the turquoise apron ends exactly
      // where the keel can touch bottom. Open ocean (no islands, no shoals) pays one comparison and
      // two uniform branches, nothing else.
      const seabed = evalSeabedDepth(vWorldXz)
      const seabedDepth: FloatNode = seabed.x
      const seabedShore: FloatNode = seabed.y
      const shallowTint = select(
        seabedDepth.lessThan(23.9),
        float(1).sub(smoothstep(0.5, 14, seabedDepth)),
        0,
      )
      // Post the apron in three hard depth steps: each contour is a chart ring a sailor can read, and
      // the innermost step turns sand-pale so a bar crest is visible before the alarm.
      const tintBand = floor(clamp(shallowTint, 0, 1).mul(3).add(0.5)).div(3)
      water = mix(water, uTurquoise, tintBand.mul(0.78))
      // Sand bleed at the very crest: a little foam-white under the turquoise, not a texture.
      water = mix(water, uFoam, smoothstep(0.92, 1, shallowTint).mul(0.2))

      // --- Whitecaps, surf and ink ------------------------------------------------------------
      // One low-frequency noise sample shapes whole foam patches; the old two-octave grain read as
      // noise at the normal chase distance and moired on the far cells. The Jacobian warps the domain
      // so the patches follow compressed crests instead of sliding over them.
      const drift = vec2(cos(uFoamOmega.mul(uTime)), sin(uFoamOmega.mul(uTime))).mul(0.35)
      const fp = vWorldXz
        .mul(0.22)
        .add(drift.mul(0.6))
        .add(vec2(jacobian.mul(0.5), jacobian.mul(0.25)))
      const breakup = vnoise(fp)
      const crestField = float(1)
        .sub(smoothstep(0.1, 0.55, jacobian))
        .mul(smoothstep(0.2, 0.62, vWaveY))
        .mul(uFoamGate)
        .mul(float(0.35).add(breakup.mul(0.95)))

      // Swell-locked surf rings: crests of harmonic 23 run up every island shore at the swell's own
      // 5.22 s period (`k * d_shore - omega * u_time`, k and omega straight from wave 0), so they
      // wrap with the ocean clock and never snap at the loop seam. `shoreR` is a clamp, not a bare
      // max: the band is exactly zero past 12 m, so clamping at 16 m changes nothing and keeps the
      // phase argument finite where the only shallow water is a shoal (d_shore = 1e9).
      const shoreR = clamp(seabedShore, 0, 16)
      const surfBand = float(1)
        .sub(smoothstep(0, 12, shoreR))
        .mul(smoothstep(-3, 0, seabedShore))
      const surfPhase = uSurfK.mul(shoreR).sub(uSurfOmega.mul(uTime))
      const surfPulse = smoothstep(0.3, 0.55, sin(surfPhase))
      const innerRing = float(1).sub(smoothstep(0, 2.4, shoreR))
      const surfRaw = surfPulse
        .mul(0.9)
        .add(innerRing.mul(1.2))
        .mul(surfBand)
        .mul(float(0.75).add(breakup.mul(0.35)))
      const surfField = select(shallowTint.greaterThan(0), surfRaw, 0)

      // Crest foam and surf feed one foam field, so both get the same flat body and the same ink
      // stroke. `shallowTint` lifts crest foam a little (Green's law stand-up) without touching the
      // vertex displacement.
      const foamField = max(crestField.mul(mix(1, 1.15, shallowTint)), surfField)
      const foamBody = smoothstep(0.5, 0.58, foamField)
      const foamHalo = smoothstep(0.42, 0.46, foamField).mul(float(1).sub(foamBody))
      water = mix(water, uInk, foamHalo.mul(0.55).mul(bandFade))
      water = mix(water, uFoam, foamBody.mul(0.95))
      const foam = clamp(foamBody, 0, 1)

      // Fade the outer water into the fog band so the clipmap rim never shows: past ~312 m the
      // surface is a flat haze-toned plane out to the 1280 m mesh edge. 190 -> 312 m matches the
      // scene fog density.
      const horizon = smoothstep(190, 312, edgeDist)
      const shadedRaw = mix(water, uHorizon, horizon)
      const foamHorizon = clamp(foam.mul(float(1).sub(horizon)), 0, 1)

      // Dedicated sun glitter through the emissive channel: a hard-edged sun lane plus a small soft
      // core, so the cel sea still gets one hot graphic sparkle instead of a photographic specular
      // smear. This is the only term the fragment detail waves tilt.
      const distGlitter = float(1).sub(smoothstep(120, 300, edgeDist))
      const refl = reflect(worldE.negate(), worldN)
      const sunAlign = dot(refl, uSunDir)
      const glint = smoothstep(0.98, 0.988, sunAlign)
      const glintSoft = pow(max(sunAlign, 0), 360).mul(0.35)
      const glitter = glint
        .mul(0.85)
        .add(glintSoft)
        .mul(float(1).sub(foamHorizon))
        .mul(distGlitter)
        .mul(smoothstep(0.04, 0.2, fresnel))
        .mul(mix(0.35, 1, bandFade))
      const emissive = uSun.mul(glitter).mul(2.2)

      colorOut.assign(shadedRaw)
      normalOut.assign(worldN)
      emissiveOut.assign(emissive)
    }).Else(() => {
      // Far field: one flat haze tone with a +Y normal and no glitter. The 190..312 m fade has
      // already reached `uHorizon`, and `bandFade`/`detailFade`/`distGlitter` are exactly zero by
      // 320 m, so this is the value the long path converges to with none of its ALU.
      colorOut.assign(uHorizon)
    })

    return OceanSurface(colorOut, normalOut, emissiveOut)
  })
  const surface = computeSurface()

  const material = new MeshToonNodeMaterial()
  material.positionNode = positionLocal.add(swellDisp)
  material.colorNode = surface.get('color') as Vec3Node
  material.emissiveNode = surface.get('emissive') as Vec3Node
  // `transformNormalToView` maps the world-space band normal through the model and view matrices.
  // The clipmap is authored flat in XZ (`world/ocean-surface.ts`) and never rotated or scaled, so
  // the model part is identity and this is exactly Godot's `VIEW_MATRIX * vec4(band_n, 0)`.
  material.normalNode = transformNormalToView(surface.get('normal') as Vec3Node)
  const lightingModel = new OceanLightingModel()
  material.setupLightingModel = (() =>
    lightingModel) as unknown as typeof material.setupLightingModel
  // Godot's exponential fog, the same linear-depth helper and fogged light colour every other
  // Helm Lab surface uses, so the far rings dissolve into the sky's haze without a seam.
  const fog = createFogUniforms()
  material.setupFog = ((_builder: NodeBuilder, outputNode: Node): Node => {
    const out = outputNode as Node<'vec4'>
    return vec4(applyLinearDepthFog(out.rgb as Vec3Node, fog.color, fog.density), out.a)
  }) as typeof material.setupFog

  // --- Payload plumbing -------------------------------------------------------------------
  const applyWavePayload = (payload: WaveShaderPayload): void => {
    // Godot's `(dx, dz, A, k)` + `(Q, omega)` repack into the TSL `(dx, dz, k, omega)` +
    // `(A, Q, 0, 0)` layout the wave helpers above read.
    const rows: ReadonlyArray<
      readonly [Vec4Uniform, Vec4Uniform, WaveShaderPayload['w0_a'], WaveShaderPayload['w0_b']]
    > = [
      [uW0A, uW0B, payload.w0_a, payload.w0_b],
      [uW1A, uW1B, payload.w1_a, payload.w1_b],
      [uW2A, uW2B, payload.w2_a, payload.w2_b],
      [uW3A, uW3B, payload.w3_a, payload.w3_b],
      [uW4A, uW4B, payload.w4_a, payload.w4_b],
      [uW5A, uW5B, payload.w5_a, payload.w5_b],
    ]
    for (const [dirK, ampQ, a, b] of rows) {
      dirK.value.set(a.x, a.y, a.w, b.y)
      ampQ.value.set(a.z, b.x, 0, 0)
    }
    const details: ReadonlyArray<readonly [Vec4Uniform, WaveShaderPayload['d0']]> = [
      [uD0, payload.d0],
      [uD1, payload.d1],
      [uD2, payload.d2],
    ]
    for (const [d, src] of details) d.value.set(src.x, src.y, src.w, src.z)
    uDetailOmega.value.set(payload.d_omega.x, payload.d_omega.y, payload.d_omega.z)
    uMottleOmega.value = payload.mottle_omega
    uFoamOmega.value = payload.foam_omega
    // Surf runs on wave 0's own clock: harmonic 23 of TAU / 120 s, the swell's 5.22 s period.
    uSurfK.value = payload.w0_a.w
    uSurfOmega.value = payload.w0_b.y
  }

  const applyCoastalSpecs = (
    islands: readonly IslandSpec[],
    shoals: readonly ShoalSpec[],
    center?: { x: number; z: number },
  ): void => {
    let selected: readonly IslandSpec[] = islands
    if (center !== undefined) {
      // Godot's streaming rule: rank by the gap between the ship and the island's apron reach,
      // so the slots follow the ship through the archipelago.
      const gap = (spec: IslandSpec): number => {
        const amp = spec.lobeAmp
        const reach =
          (spec.radius + spec.shoalMargin) *
          (1 + Math.abs(amp.x) + Math.abs(amp.y) + Math.abs(amp.z) + Math.abs(amp.w))
        return Math.hypot(spec.pos.x - center.x, spec.pos.z - center.z) - reach
      }
      selected = [...islands].sort((a, b) => gap(a) - gap(b))
    }
    const count = Math.min(selected.length, ISLE_SLOTS)
    for (let slot = 0; slot < ISLE_SLOTS; slot++) {
      const entry = isleSlots[slot]
      if (entry === undefined) continue
      const spec = selected[slot]
      if (spec === undefined) {
        entry.spec.value.set(0, 0, 0, 0)
        entry.amp.value.set(0, 0, 0, 0)
        entry.phase.value.set(0, 0, 0, 0)
        continue
      }
      entry.spec.value.set(
        spec.pos.x,
        spec.pos.z,
        spec.radius * ISLAND_ROCK_RATIO,
        spec.radius + spec.shoalMargin,
      )
      entry.amp.value.set(spec.lobeAmp.x, spec.lobeAmp.y, spec.lobeAmp.z, spec.lobeAmp.w)
      entry.phase.value.set(spec.lobePhase.x, spec.lobePhase.y, spec.lobePhase.z, spec.lobePhase.w)
    }
    uIsleCount.value = count

    const shoal = shoals[0]
    if (shoal === undefined) {
      uShoal.value.set(0, 0, 0, 0)
      uShoalDepth.value = DEEP_DEPTH
      uShoalCount.value = 0
    } else {
      uShoal.value.set(shoal.pos.x, shoal.pos.z, shoal.radius, shoal.outerRadius)
      uShoalDepth.value = shoal.crestDepth
      uShoalCount.value = 1
    }
  }

  return {
    material,
    uniforms: {
      uTime,
      uGridOrigin,
      uW0A,
      uW0B,
      uW1A,
      uW1B,
      uW2A,
      uW2B,
      uW3A,
      uW3B,
      uW4A,
      uW4B,
      uW5A,
      uW5B,
      uD0,
      uD1,
      uD2,
      uDetailOmega,
      uMottleOmega,
      uFoamOmega,
      uSunDir,
      uFoamGate,
      uFadeStart,
      uFadeEnd,
      uInk,
      uShadow,
      uDeep,
      uShallow,
      uHighlight,
      uFoam,
      uHorizon,
      uZenith,
      uSun,
      uTurquoise,
      uIsle: isle,
      uIsleAmp: isleAmp,
      uIslePh: islePhase,
      uIsleCount,
      uShoal,
      uShoalDepth,
      uShoalCount,
      uSurfK,
      uSurfOmega,
    },
    applyWavePayload,
    applyCoastalSpecs,
  }
}
