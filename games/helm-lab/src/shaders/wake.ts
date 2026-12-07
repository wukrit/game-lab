// Port of games/helm-lab/shaders/wake.gdshader to Three.js r187 TSL.
//
// Helm Lab Kelvin wake ribbon, drawn as a cel print: two flat white arms, a pale blue shade
// underneath and a dark navy ink stroke around each foam shape.
//
// One quad per wake segment, laid flat on the sea and stretched across the 19.47 deg Kelvin
// envelope by the wake system. There is no clock in here: the ship's total distance travelled
// arrives as `uArcNow` on simulation ticks, and every instance carries its own emission state in
// an `InstancedBufferAttribute` (`aWake`), so pausing or bridge stepping freezes the pattern
// exactly like the sim (no `uTime`, and no screen/depth textures).
//
// The pattern is analytic ship-wave physics for a hull making `U` metres per second:
//   * divergence arms at arcsin(1/3) = 19.47 deg off the track (tan = 0.3536), widening as
//     `0.3536 * d_bow` from the bow,
//   * cusp wavelets spaced `s = 2.424 * U^2 / g` along each arm, used here to breathe the arm
//     width like a hand-inked stroke,
//   * a transverse train behind the stern with `lambda = 2 * PI * U^2 / g`,
//   * a turbulent stern core broken into a few large scallops (never per-pixel grain).
// `U` is the speed *at emission*, so an old segment keeps the wavelength of the sea state that
// made it: the wake has real dispersive memory when the ship slows or accelerates.
//
// Detail (transverse stripes, core scallops, ink) fades with camera distance, leaving only the
// flat arms and core so the ribbon never turns into a shimmering striped field far astern.
// `length(positionView)` is the view-space distance, exactly Godot's `length(VERTEX)`.
//
// Colour: Three.js works in linear-sRGB, so `new Color('#hex')` is already the linear value the
// Godot palette pre-linearised on the CPU. No `lab_engine_inverse()` round trip is needed: the
// material writes linear colour and the renderer owns the output transform. ALPHA is linear
// coverage, exactly as `ALPHA` is in Godot.

import {
  attribute,
  clamp,
  exp,
  float,
  length,
  max,
  mix,
  positionView,
  sin,
  smoothstep,
  step,
  uniform,
  uv,
  vec4,
} from 'three/tsl'
import {
  Color,
  DoubleSide,
  MeshBasicNodeMaterial,
  type Node,
  type NodeBuilder,
  Vector3,
} from 'three/webgpu'

/** Godot `TAN_KELVIN`: tan(19.47 deg) = tan(arcsin(1/3)). */
const TAN_KELVIN = 0.3536
/** Godot `TAU_F`: full turn, used for the cusp and transverse spacings. */
const TAU_F = 6.2831853
/** Godot `GRAVITY`: deep-water wave dispersion. */
const GRAVITY = 9.81

/** Scene fog colour from `view.gd` (`#94cbe0`), linear-sRGB. */
const FOG_COLOR = '#94cbe0'
/** Godot `FOG_DENSITY`; the fog factor is `1 - exp(-depth * density)`. */
const FOG_DENSITY = 0.0012

/** Godot `wake_color`: the flat white foam body (`#f5feff`). */
const WAKE_COLOR = '#f5feff'
/** Godot `wake_shade_color`: the pale blue under the core (`#98dcf0`). */
const WAKE_SHADE_COLOR = '#98dcf0'
/** Godot `wake_ink_color`: the dark navy stroke around every shape (`#061e34`). */
const WAKE_INK_COLOR = '#061e34'

/** Default hull beam in metres, matching `u_hull_beam` in `wake.gdshader`. */
const DEFAULT_BEAM = 3.6
/** Default hull length in metres, matching `u_hull_length` in `wake.gdshader`. */
const DEFAULT_SHIP_LENGTH = 11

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

export interface WakeMaterialOptions {
  /** Foam body colour; the Godot default is `#f5feff`. */
  wakeColor?: string
  /** Pale blue core shade; the Godot default is `#98dcf0`. */
  shadeColor?: string
  /** Navy ink stroke; the Godot default is `#061e34`. */
  inkColor?: string
}

/** Reactive uniforms of the wake material, pushed once per simulation tick. */
export interface WakeUniforms {
  /** Ship distance travelled since the ribbon's arc origin, in metres. */
  uArcNow: FloatUniform
  /** Hull beam in metres (stern core width and arm offset). */
  uBeam: FloatUniform
  /** Hull length in metres (bow reach of the Kelvin envelope). */
  uShipLength: FloatUniform
  /** Flat white foam body. */
  uWakeColor: Vec3Uniform
  /** Pale blue core shade. */
  uShadeColor: Vec3Uniform
  /** Navy ink stroke. */
  uInkColor: Vec3Uniform
}

export interface WakeMaterial {
  material: MeshBasicNodeMaterial
  uniforms: WakeUniforms
}

/** `fog(#94cbe0, 1 - exp(-depth * 0.0012))`, depth measured along the view axis. */
function linearFog(outputNode: Node, fogColor: Vec3Node): Node<'vec4'> {
  const out = outputNode as Node<'vec4'>
  const depth = positionView.z.negate().max(0)
  const factor = float(1)
    .sub(exp(depth.mul(-FOG_DENSITY)))
    .clamp(0, 1)
  return vec4(mix(out.rgb, fogColor, factor), out.a)
}

/**
 * Build the Kelvin wake material.
 *
 * The material is transparent, writes no depth and never culls, exactly Godot's
 * `unshaded, cull_disabled, depth_draw_never, blend_mix`. Feed it an `InstancedMesh` whose
 * geometry carries `aWake = (ageFrac, arcAtEmission, speedAtEmission, halfWidth)` as an
 * `InstancedBufferAttribute`, and drive `uniforms.uArcNow` from the sim tick.
 */
export function createWakeMaterial(opts: WakeMaterialOptions = {}): WakeMaterial {
  const uArcNow = uniform(0)
  const uBeam = uniform(DEFAULT_BEAM)
  const uShipLength = uniform(DEFAULT_SHIP_LENGTH)
  const uWakeColor = linearColor(opts.wakeColor ?? WAKE_COLOR)
  const uShadeColor = linearColor(opts.shadeColor ?? WAKE_SHADE_COLOR)
  const uInkColor = linearColor(opts.inkColor ?? WAKE_INK_COLOR)
  const uFogColor = linearColor(FOG_COLOR)

  // The ribbon has no UVs of its own beyond the unit quad: uv().x runs across the wake and
  // uv().y along the segment (0 = bow end, 1 = aft). `aWake` is per-instance and constant across
  // the quad, so a direct attribute read is exact; TSL turns it into a varying for the fragment.
  const custom = attribute('aWake', 'vec4')
  const uvNode = uv()
  const w = uvNode.x.sub(0.5).mul(2).mul(custom.w)
  const dBehind = max(uArcNow.sub(custom.y).add(uvNode.y.sub(0.5).mul(2)), 0)
  const dBow = dBehind.add(uShipLength.mul(0.5))

  const uEff = max(custom.z, 2)
  const camDist = length(positionView)
  // Keep the drawn detail as clean broad shapes; past ~80 m only the flat foam survives.
  const nearK = float(1).sub(smoothstep(40, 85, camDist))

  // Kelvin divergence arm: a hard-edged stroke riding the 19.47 deg envelope. The cusp wavelets
  // breathe its width (0.55..0.85 m) so the V reads as an inked line rather than a rail.
  const armCenter = float(TAN_KELVIN).mul(dBow).add(uBeam.mul(0.25))
  const sCusp = max(float(2.424).mul(uEff).mul(uEff).div(GRAVITY), 2.5)
  const cusp = float(0.5).add(float(0.5).mul(sin(float(TAU_F).mul(dBow).div(sCusp))))
  const armW = float(0.55).add(float(0.3).mul(cusp)).add(float(0.02).mul(dBow))
  const armD = w.abs().sub(armCenter).abs().div(armW)
  const armBody = float(1).sub(smoothstep(0.62, 1.0, armD))
  // The ink outline lives just outside the white body: a crisp navy contour, distance-lightened
  // so a far ribbon keeps a hint of the stroke without a sub-pixel shimmer.
  const armInk = smoothstep(0.92, 1.0, armD)
    .mul(float(1).sub(smoothstep(1.18, 1.34, armD)))
    .mul(mix(0.3, 1.0, nearK))

  // Transverse train: hard standing crests across the wake, only inside the arms and only near
  // the camera. Broad bands, not per-pixel grain, so they never moire at the horizon.
  const lambdaT = max(float(TAU_F).mul(uEff).mul(uEff).div(GRAVITY), 5.0)
  const insideV = float(1).sub(smoothstep(armCenter.mul(0.7), armCenter.mul(1.02), w.abs()))
  const trans = insideV
    .mul(smoothstep(0.55, 0.65, sin(float(TAU_F).mul(dBehind).div(lambdaT))))
    .mul(0.24)
    .mul(nearK)
    .mul(exp(custom.x.mul(-1.2)))

  // Turbulent stern core: one wide flat ribbon, scalloped into large shapes and shaded cold at
  // its heart. The scallop rate is per-metre and clock-free, so a frozen mound is frozen.
  const coreHalf = max(uBeam.mul(0.42), 1.0)
  const coreD = w.abs().div(coreHalf)
  const coreBody = float(1).sub(smoothstep(0.65, 1.0, coreD))
  const scallop = step(0.3, sin(dBehind.mul(0.9).add(w.mul(1.2)).add(1.3)))
  const core = coreBody.mul(float(0.58).add(float(0.42).mul(scallop))).mul(exp(custom.x.mul(-2.2)))
  const coreInk = smoothstep(0.92, 1.0, coreD)
    .mul(float(1).sub(smoothstep(1.1, 1.28, coreD)))
    .mul(exp(custom.x.mul(-2.0)))
    .mul(mix(0.25, 1.0, nearK))

  // Quad-edge and lifetime fades, plus a speed gate so a parked hull leaves no phantom wake.
  // The outer fade starts at 0.88 of the quad so the Kelvin arms (which sit near 0.84 of the
  // quad edge on long segments) are never clipped by their own container.
  const edgeX = float(1).sub(smoothstep(0.88, 1.0, uvNode.x.mul(2).sub(1).abs()))
  const edgeY = smoothstep(0, 0.28, uvNode.y).mul(float(1).sub(smoothstep(0.72, 1.0, uvNode.y)))
  const fadeIn = smoothstep(0, 0.06, custom.x.add(0.02))
  const fadeOut = float(1).sub(smoothstep(0.5, 1.0, custom.x))
  const lifeFade = fadeIn.mul(fadeOut)
  const speedFade = clamp(custom.z.sub(0.8).div(2.5), 0, 1)
  const shapeFade = edgeX.mul(edgeY).mul(lifeFade).mul(speedFade)

  // Flat two-tone foam: white arms over a pale blue core shadow, then the ink stroke on top.
  const body = clamp(armBody.mul(0.72).add(trans.mul(0.55)).add(core.mul(0.8)), 0, 1)
  const ink = clamp(armInk.mul(0.85).add(coreInk.mul(0.75)), 0, 1)
  const shadeMix = clamp(core.mul(0.7).add(trans.mul(0.5)), 0, 1).mul(0.55)
  const foam = mix(uWakeColor, uShadeColor, shadeMix)
  const colorLin = mix(foam, uInkColor, clamp(ink.mul(1.7), 0, 1))
  const alpha = clamp(body.add(ink.mul(0.72)).mul(shapeFade).mul(0.8), 0, 0.8)

  const material = new MeshBasicNodeMaterial({
    side: DoubleSide,
    transparent: true,
    depthWrite: false,
  })
  material.colorNode = vec4(colorLin, alpha)
  // Godot's exponential depth fog, same colour and density as the scene's `#94cbe0` haze. The
  // built-in `FogExp2` factor is squared, so the override reproduces the Godot curve exactly.
  material.setupFog = ((_builder: NodeBuilder, outputNode: Node): Node =>
    linearFog(outputNode, uFogColor)) as typeof material.setupFog

  return {
    material,
    uniforms: {
      uArcNow,
      uBeam,
      uShipLength,
      uWakeColor,
      uShadeColor,
      uInkColor,
    },
  }
}
