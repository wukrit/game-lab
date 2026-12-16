// Six simulated Gerstner waves feed a nested clipmap. Their displacement stays identical to
// buoyancy. Three scales of tileable wavelets perturb the reflected light, foam and shoals only.
// The normal, depth, crest compression and the ribbon of wash around the hull are analytic.
// Implicit texture reads precede the non-uniform distance branch to keep derivatives valid on WebGPU.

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
  struct,
  texture,
  transformNormalToView,
  uniform,
  varying,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import {
  Color,
  type DataTexture,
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
import { DEEP_DEPTH, ISLAND_ROCK_RATIO } from '../sim/seabed.ts'
import type { IslandSpec, ShoalSpec } from '../sim/types.ts'
import { WAVE_LOOP_PERIOD, type WaveShaderPayload } from '../sim/waves.ts'
import type { Atmosphere } from './atmosphere.ts'
import { createSurfaceFog, FOG_COLOR_HEX, FOG_LIGHT_ENERGY } from './fog.ts'

import type { SkyUniforms } from './sky.ts'

// --- Constants shared with the Godot material ------------------------------------------------

/** Godot `u_fade_start`: radial band where the vertex displacement starts flattening. */
const FADE_START = 160
/** Godot `u_fade_end`: radial band where the vertex displacement is fully flat. */
const FADE_END = 310
/** The six island slots the fragment stage can stream. */
const ISLE_SLOTS = 6

/** Sun direction from `view.gd` (`Vector3(70, 46, 52).normalized()`). */
const SUN_DIR = new Vector3(0.7098, 0.4664, 0.5272)

/** Cel sea stops (`ocean_surface.gd`): shadow, deep marine, teal, pale sun-facing crest. */
const SHADOW_COLOR = '#063069'
const DEEP_COLOR = '#065998'
const SHALLOW_COLOR = '#00b4b7'
const HIGHLIGHT_COLOR = '#72ffe6'
/** Whitecap body (`#eefaff`). */
const FOAM_COLOR = '#eefaff'
/** Navy ink stroke around every foam shape (`#041a2e`). */
const INK_COLOR = '#041a2e'
/** Beer-Lambert reef turquoise (`ocean_surface.gd` `TURQUOISE_COLOR`, `#13e3c8`). */
const TURQUOISE_COLOR = '#13e3c8'
/**
 * Horizon stop for the analytic sky and the far-field sea. It is the scene fog colour at Godot's
 * `fog_light_energy` (0.78), exactly what `fog.ts` hands every other Helm Lab surface, so the
 * haze-toned far rings and the fogged sky meet without a dark seam.
 */
const HORIZON_COLOR = FOG_COLOR_HEX
/** Analytic sky zenith stop. */
const ZENITH_COLOR = '#288ad2'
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

/** Reactive uniforms of the ocean material. */
export interface OceanUniforms {
  /** Interpolated ship centre and aft axis in XZ, half-beam/length, and speed in m/s. */
  uHullPose: Vec4Uniform
  uHullSize: Vec2Uniform
  uSpeed: FloatUniform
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
export function createOceanMaterial(
  ripples: DataTexture,
  air: Atmosphere,
  bank: DataTexture,
  sky: SkyUniforms,
): OceanMaterial {
  const uHullPose = uniform(new Vector4(0, 0, 0, 1))
  const uHullSize = uniform(new Vector2(1.8, 5.5))
  const uSpeed = uniform(0)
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

  // Chart depth follows the submerged rock wall. Surf follows the visible
  // beach, accounting for the rise and fall of the swell. Beyond the widest
  // lobe we can skip the bearing and four coastal harmonics entirely.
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
      If(r.lessThan(reach), () => {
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
          // The shelf falls from 0.35 m to -0.30 m across the 0.96–1.05
          // rings. Approximate the moving waterline along this bearing.
          const wetRadius = spec.z
            .div(ISLAND_ROCK_RATIO)
            .mul(clamp(float(1.008).sub(positionWorld.y.mul(0.138)), 0.88, 1.12))
          shore.assign(min(shore, rn.sub(wetRadius).mul(f)))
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
  // detail waves, the six island `atan` seams and the Fresnel/SSS/glitter ALU.
  // `ocean.ts` calls no `fwidth()`, so this non-uniform branch is WGSL- and GLSL-safe.
  const computeSurface = Fn(() => {
    const colorOut = vec3(0).toVar('oceanColor')
    const normalOut = vec3(0, 1, 0).toVar('oceanNormal')
    const emissiveOut = vec3(0).toVar('oceanEmissive')

    const phase = uTime.div(WAVE_LOOP_PERIOD)
    // Both drifts make an integer number of turns before the wave clock wraps.
    const uv = vWorldXz.mul(0.056).add(vec2(sin(uMottleOmega.mul(uTime)), vWaveY).mul(0.042))
    const chop = texture(ripples, uv.sub(phase.mul(vec2(6, 2)))).toVar()
    const grain = texture(
      ripples,
      vWorldXz.yx.mul(vec2(0.23, -0.17)).add(phase.mul(vec2(5, -8))),
    ).toVar()

    // Short cross-ripples ride the larger facets. Their two UV translations
    // close on whole tile boundaries at the wave loop seam.
    const capillaryUV = vec2(dot(vWorldXz, vec2(0.49, 0.17)), dot(vWorldXz, vec2(-0.085, 0.245)))
      .sub(phase.mul(vec2(19, 3)))
      .add(chop.rg.mul(0.085))
    const ripple = texture(ripples, capillaryUV).toVar()

    If(edgeDist.lessThan(320), () => {
      const weather = air.at(vWorldXz).toVar()
      const squall = weather.g
      const near = smoothstep(24, 106, edgeDist).oneMinus()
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
      const detailGain = mix(0.29, 1, vDispFade).mul(mix(0.25, 1, detailFade))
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

      const roughness = float(0.84).add(weather.a.mul(0.32)).add(squall.mul(0.54))
      const slopes = chop.rg
        .sub(0.5)
        .mul(0.26)
        .add(grain.gr.sub(0.5).mul(vec2(0.28, -0.23)))
        .add(ripple.rg.sub(0.5).mul(vec2(0.245, 0.14)).mul(near))
        .mul(roughness)
        .mul(detailGain)
      const tx = vec3(float(1).sub(sxx), cx.add(slopes.x), sxz.negate())
      const tz = vec3(sxz.negate(), cz.add(slopes.y), float(1).sub(szz))
      const worldN = cross(tz, tx).normalize()
      const worldE = cameraPosition.sub(positionWorld).normalize()
      const ndote = clamp(dot(worldN, worldE), 0, 1)
      const fresnel = float(0.025).add(pow(float(1).sub(ndote), 4).mul(0.975))

      // A broad wash of displaced colour under narrower facets. The two scales of reflection
      // break up the swell without erasing the shape of the six underlying waves.
      const facing = dot(bandN, uSunDir).sub(uSunDir.y).mul(air.direct)
      const fleck = dot(worldN, uSunDir).sub(uSunDir.y).mul(air.direct)
      const tone = clamp(
        float(0.45)
          .add(facing.mul(0.86))
          .add(fleck.mul(0.61))
          .add(vWaveY.mul(0.29))
          .add(chop.a.sub(0.5).mul(0.22)),
        0,
        1,
      )
      const shade = mix(uShadow, uDeep, smoothstep(0.04, 0.51, tone))
      const cyan = smoothstep(0.32, 0.88, tone)
        .mul(0.75)
        .add(smoothstep(0.54, 0.59, tone).mul(0.16))
      const crest = smoothstep(0.76, 1, tone)
      let base = mix(mix(shade, uShallow, cyan), uHighlight, crest.mul(0.54))
      const storm = max(smoothstep(0.55, 1.18, uFoamGate), squall.mul(0.68))
      base = mix(mix(uDeep, uShallow, 0.16), base, bandFade)
      base = mix(base, uShadow, storm.mul(0.58))

      const refl = reflect(worldE.negate(), worldN)
      const skyT = clamp(refl.y.mul(1.72), 0, 1)
      // Project the same moving cloud bank used by the sky onto the wave
      // normals. Sample a softer mip explicitly inside the clipmap branch.
      const longitude = atan(refl.x, refl.z.negate())
      const reflectedUV = vec2(
        longitude
          .mul(3 / (2 * Math.PI))
          .add(0.5)
          .add(sky.uBankWind.x),
        refl.y.mul(2.85),
      )
      const cloud = texture(bank, reflectedUV).level(float(4))
      const cloudLight = mix(sky.uCloudShade, sky.uCloudLit, cloud.r)
      const skyRefl = mix(
        mix(uHorizon, uZenith, smoothstep(0.01, 0.86, skyT)),
        cloudLight,
        cloud.a.mul(smoothstep(0.01, 0.12, refl.y)).mul(0.54),
      )
      const silver = smoothstep(0.63, 0.8, fresnel).mul(0.18)
      let water = mix(
        base,
        skyRefl,
        fresnel
          .mul(0.68)
          .add(silver)
          .mul(mix(1, 0.56, storm)),
      )

      // --- Coastal seabed ---------------------------------------------------------------------
      // The same depth `sim/seabed.ts` hands the grounding tier, so the turquoise apron ends exactly
      // where the keel can touch bottom. Open ocean (no islands, no shoals) pays one comparison and
      // two uniform branches, nothing else.
      const seabed = evalSeabedDepth(positionWorld.xz)
      const seabedDepth: FloatNode = seabed.x
      const seabedShore: FloatNode = seabed.y
      const shallowTint = select(
        seabedDepth.lessThan(23.9),
        float(1).sub(smoothstep(0.5, 14, seabedDepth)),
        0,
      )
      // Light refracts across the bottom in two drifting scales. At grazing
      // angles the sky reflection wins over the submerged sand.
      const caustics = chop.b.mul(0.69).add(grain.b.mul(0.36))
      const bottom = shallowTint.mul(fresnel.mul(-0.74).add(1))
      const sand = smoothstep(0.1, 4.2, seabedDepth).oneMinus()
      const lagoon = mix(uTurquoise, vec3(0.76, 0.93, 0.59), sand.mul(0.69))
      water = mix(water, lagoon, bottom.mul(0.77))
      water = mix(water, uFoam, bottom.mul(bottom).mul(caustics.mul(0.64).add(0.07)))

      const reefColor = water.toVar()
      // Small schools seen through the translucent colour of the reef. Use
      // world positions and actual depth so the silhouettes stay submerged.
      If(seabedDepth.lessThan(10).and(edgeDist.lessThan(60)), () => {
        const swim = air.clock.mul(0.84)
        const shoalUV = vWorldXz.add(vec2(swim, swim.mul(0.45).sin().mul(1.3)))
        const group = shoalUV.div(vec2(12, 8))
        const shoalHash = sin(dot(group.floor(), vec2(13.71, 37.27)))
          .mul(723.345)
          .fract()
        const flock = smoothstep(0.14, 0.36, group.fract().sub(0.5).length())
          .oneMinus()
          .mul(smoothstep(0.36, 0.5, shoalHash))
        const tile = shoalUV.div(vec2(1.32, 0.84))
        const id = sin(dot(tile.floor(), vec2(47.39, 17.72))).mul(141.5)
        const fishUV = tile
          .fract()
          .sub(0.5)
          .add(vec2(id.fract().sub(0.5).mul(0.35), id.sin().mul(0.21)))
        const fx = fishUV.x,
          fy = fishUV.y.add(
            sin(id.add(swim.mul(9)))
              .mul(fx)
              .mul(0.24),
          )
        const fish = smoothstep(0.86, 1.16, vec2(fx.mul(5.6), fy.mul(11)).length()).oneMinus()
        const tail = smoothstep(0.09, 0.13, fx.sub(0.25).abs().add(fy.abs().mul(0.88))).oneMinus()
        const shoal = flock
          .mul(max(fish, tail))
          .mul(smoothstep(1, 2, seabedDepth))
          .mul(smoothstep(6, 10, seabedDepth).oneMinus())
          .mul(smoothstep(32, 60, edgeDist).oneMinus())
        reefColor.assign(mix(reefColor, reefColor.mul(vec3(0.1, 0.36, 0.5)), shoal.mul(0.7)))
      })
      water = reefColor
      const breakup = chop.a.mul(0.46).add(grain.a.mul(0.36)).add(ripple.a.mul(0.18))
      const fizz = breakup.add(grain.b.mul(0.33)).add(ripple.b.mul(0.27))
      // A crest only breaks on the compressed side. Wind and rain tear
      // the lip into smaller patches without altering the buoyancy field.
      const compression = smoothstep(0.74, 0.96, jacobian).oneMinus()
      const face = dot(bandN.xz, uW0A.xy).add(slopes.x.mul(0.28))
      const lip = smoothstep(0.012, 0.095, abs(face.sub(0.028))).oneMinus()
      const lace = smoothstep(0.33, 0.75, fizz)
      const crestField = compression
        .mul(smoothstep(0.12, 0.59, vWaveY))
        .mul(uFoamGate.mul(0.4).add(0.54).add(squall.mul(0.38)))
        .mul(lace.mul(0.88).add(0.18))
        .mul(lip.mul(0.72).add(0.28))
        .mul(bandFade)
      // Narrow contact foam and a broken advancing breaker. Clamp the
      // distance before the sine for open water with no island in range.
      const shoreR = clamp(seabedShore, -3, 14)
      const strand = shoreR.add(breakup.sub(0.5).mul(0.86))
      const surfPhase = uSurfK.mul(strand).mul(7).add(uSurfOmega.mul(uTime)).add(chop.a.mul(1.4))
      const surfPulse = smoothstep(0.57, 0.98, sin(surfPhase))
      const edge = smoothstep(0.08, 1.25, strand).oneMinus()
      const surfField = edge
        .mul(0.95)
        .add(surfPulse.mul(0.78))
        .mul(smoothstep(-2.8, -0.52, shoreR))
        .mul(smoothstep(1.1, 8, shoreR).oneMinus())
        .mul(lace.mul(0.83).add(0.38))

      // The boat casts a cool, soft contact shadow even at mobile shadow quality. Make
      // the bow narrower than the transom and spread the white collar as the boat accelerates.
      const delta = positionWorld.xz.sub(uHullPose.xy)
      const along = dot(delta, uHullPose.zw).div(uHullSize.y)
      const across = abs(delta.x.mul(uHullPose.w).sub(delta.y.mul(uHullPose.z))).div(uHullSize.x)
      const hull = max(
        abs(along),
        across.add(along.mul(along).mul(mix(0.84, 0.29, smoothstep(-1, 0.4, along)))),
      )
      const shadow = float(1).sub(smoothstep(0.64, 1.53, hull.add(slopes.x)))
      water = mix(water, uInk, shadow.mul(0.59))
      const wash = float(1)
        .sub(smoothstep(0.74, 1.21, hull.sub(fizz.mul(0.31))))
        .mul(mix(0.1, 0.66, smoothstep(0.25, 5, uSpeed)))
        .mul(fizz.mul(1.44).add(0.16))
      const foamField = max(max(crestField, surfField), wash)
      const foam = smoothstep(0.42, 0.66, foamField.add(fizz.sub(0.5).mul(0.31)))
      water = mix(water, uHighlight, smoothstep(0.16, 0.46, foamField).mul(0.48))
      water = mix(water, uFoam, foam)
      const horizon = smoothstep(114, 312, edgeDist)
      const shadedRaw = mix(water, uHorizon, horizon)

      // White flecks in the sky reflection plus a tighter warm path under the sun.
      const sunAlign = clamp(dot(refl, uSunDir), 0, 1)
      const shine = smoothstep(0.988, 0.998, sunAlign).add(pow(sunAlign, 72).mul(0.27))
      const glitter = smoothstep(0.67, 0.84, ripple.a.mul(0.51).add(grain.a.mul(0.49)))
        .mul(smoothstep(0.03, 0.22, fleck))
        .mul(near)
        .mul(0.76)
      const emissive = uSun
        .mul(shine.mul(1.25).add(glitter))
        .mul(bandFade)
        .mul(float(1).sub(foam))
        .mul(float(1).sub(storm.mul(0.78)))

      const patch = weather.a.mul(smoothstep(0.09, 0.88, grain.b.add(chop.a).mul(0.63)))
      const cloudDim = weather.r.mul(0.44).add(patch.mul(0.23)).mul(horizon.oneMinus())
      const cool = mix(shadedRaw, shadedRaw.mul(vec3(0.26, 0.42, 0.56)), cloudDim)
      const nightSea = mix(
        cool,
        cool.mul(vec3(0.28, 0.53, 0.72)),
        air.night.mul(horizon.oneMinus()),
      )
      const day = mix(
        nightSea,
        nightSea.mul(vec3(0.62, 0.75, 1.16)),
        air.sunset.mul(smoothstep(10, 60, edgeDist)).mul(horizon.oneMinus()),
      )
      const curtain = smoothstep(18, 118, edgeDist).mul(
        weather.g.mul(0.54).add(weather.b.mul(0.37)),
      )
      const rainSheen = mix(day, uHorizon, squall.mul(fresnel).mul(0.35))
      colorOut.assign(mix(rainSheen, uHorizon, curtain))
      If(weather.g.greaterThan(0.01).and(edgeDist.lessThan(49)), () => {
        const ringUV = positionWorld.xz.mul(1.04).add(chop.rb.mul(0.067))
        const cell = ringUV.floor()
        const key = cell.dot(vec2(17.819, 62.39))
        const rate = sin(key.mul(0.375)).mul(0.39).add(1.89)
        const age = air.clock.mul(rate).add(sin(key.mul(0.28)).mul(244.612))
        const h = key.add(age.floor().mul(4.16))
        const shift = sin(vec2(h, h.add(1.95)))
          .mul(1047.71)
          .fract()
          .sub(0.5)
          .mul(0.52)
        const rad = length(ringUV.fract().sub(0.5).sub(shift))
        const pulse = age.fract()
        const ring = smoothstep(0.018, 0.049, abs(rad.sub(pulse.mul(shift.x.mul(0.18).add(0.205)))))
          .oneMinus()
          .mul(pulse.oneMinus())
        const crest = smoothstep(0.024, 0.063, rad)
          .oneMinus()
          .mul(smoothstep(0.11, 0.32, pulse).oneMinus())
        const marks = ring
          .mul(0.19)
          .add(crest.mul(0.61))
          .mul(float(1).sub(smoothstep(18, 49, edgeDist)))
        colorOut.assign(mix(colorOut, uFoam, marks.mul(weather.g)))
      })
      normalOut.assign(worldN)
      emissiveOut.assign(
        emissive
          .mul(weather.r.mul(-0.7).add(1))
          .add(foam.mul(vec3(0.003, 0.18, 0.4)).mul(air.night)),
      )
    }).Else(() => {
      // Far field: one flat haze tone with a +Y normal and no glitter. The 114..312 m fade has
      // already reached `uHorizon`, and `bandFade`/`detailFade` are exactly zero by
      // 320 m, so this is the value the long path converges to.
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
  material.setupFog = createSurfaceFog(air.fog)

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
      uHullPose,
      uHullSize,
      uSpeed,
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
