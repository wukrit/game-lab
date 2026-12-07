// Port of games/helm-lab/shaders/pennant.gdshader to Three.js r187 TSL.
//
// Helm Lab masthead wind pennant, Prism Lab cel treatment.
//
// The mesh is one tapered triangle in the ship's XY plane streaming along -Z: the hoist edge sits
// at the masthead (z = 0) and the tip at z = -uFlagLength. The pennant node is re-aimed down the
// apparent-wind direction every sync, so this shader only bends the cloth along its own length:
// the tip sways vertically and flutters sideways, fading to nothing at the mast.
//
// Look: the class's saturated accent colour (shared exactly with its sail band) with Prism Lab's
// view-facing toon band (`floor(ndotv * 3.5) / 3.0`) and a hard-step lighting model, so the ribbon
// reads as two clean cloth faces even when it is backlit against the sky. A marine-ink binding
// follows both long edges and caps the hoist and tip, giving the silhouette an edge the
// zero-thickness ribbon cannot catch from geometry.
//
// Both travelling waves are exact integer harmonics of the 120 s sim loop (TAU / 120 s), passed
// in as uniforms derived from `harmonicOmega()` so the cloth closes seamlessly when the wrapped
// clock folds back to zero (docs/GOTCHAS.md): harmonic 211 (11.047934 rad/s) is the slow, heavy
// flap and harmonic 337 (17.645279 rad/s) the fast tip shiver.
//
// Colour: Three.js works in linear-sRGB, so `new Color('#hex')` is already the linear value the
// Godot palette pre-linearised on the CPU. No `lab_engine_inverse()` round trip is needed: the
// material writes linear colour and the renderer owns the output transform. GOLD/INK are the
// shader's own linear constants and stay untouched, exactly as in `pennant.gdshader`.

import {
  abs,
  clamp,
  cos,
  diffuseColor,
  dot,
  float,
  floor,
  fwidth,
  max,
  min,
  mix,
  normalView,
  positionGeometry,
  positionView,
  positionViewDirection,
  select,
  sin,
  smoothstep,
  step,
  transformNormalToView,
  uniform,
  varying,
  vec3,
  vec4,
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

/** Godot `GOLD_LIN`: warm brass thread inside the ink binding. Already linear. */
const GOLD = vec3(0.58, 0.37, 0.08)
/** Godot `INK_LIN`: marine dark ink for the binding. Already linear. */
const INK = vec3(0.016, 0.018, 0.024)

/** Scene fog colour from `view.gd` (`#94cbe0`), linear-sRGB. */
const FOG_COLOR = '#94cbe0'
/** Godot `FOG_DENSITY`; the fog factor is `1 - exp(-depth * density)`. */
const FOG_DENSITY = 0.0012

/** Harmonic 211 of TAU / 120 s: the slow, heavy flap (`u_omega_a`). */
const OMEGA_A = (211 * (Math.PI * 2)) / 120
/** Harmonic 337 of TAU / 120 s: the fast tip shiver (`u_omega_b`). */
const OMEGA_B = (337 * (Math.PI * 2)) / 120

/** Sloop accent (`#c0392b`), the shared canvas/pennant colour of the class. */
const DEFAULT_COLOR = '#c0392b'
/** Sloop emission glow (`#7a1220`). */
const DEFAULT_GLOW = '#7a1220'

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

/** The ribbon normal flipped toward the eye, so both cloth faces light alike. */
function flippedNormal(): Vec3Node {
  return select(dot(normalView, positionViewDirection).lessThan(0), normalView.negate(), normalView)
}

/**
 * Two hard diffuse steps and a strong through-light: a pennant is usually seen backlit from the
 * deck, and the cloth should stay a readable red rather than falling to silhouette.
 */
class PennantLightingModel extends LightingModel {
  override direct({ lightColor, lightDirection, reflectedLight }: LightingModelDirectInput): void {
    const color = lightColor as Vec3Node
    const direction = lightDirection as Vec3Node
    const directDiffuse = reflectedLight.directDiffuse as Vec3Node
    const n = flippedNormal()

    const ndl = clamp(dot(n, direction), 0, 1)
    const cel = select(ndl.greaterThan(0.55), 1, select(ndl.greaterThan(0.18), 0.55, 0))
    const through = clamp(dot(n.negate(), direction), 0, 1)
    const lit = max(cel, select(through.greaterThan(0.3), 0.4, 0))

    // `DIFFUSE_LIGHT += LIGHT_COLOR * ATTENUATION * cel` with the albedo folded in exactly as
    // Godot's pipeline multiplies ALBEDO. Three's `lightColor` is radiance (no `* PI`), so no
    // 1/PI: this matches `CelLightingModel` and keeps the pennant as bright as the hull.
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

export interface PennantMaterialOptions {
  /** Class accent colour; the sloop default is `#c0392b`. */
  color?: string
  /** Class emission glow; the sloop default is `#7a1220`. */
  glow?: string
  /** Hoist-to-tip length in metres. */
  flagLength?: number
  /** Tip sway amplitude in metres. */
  sway?: number
  /** Emission scale; Godot's `u_emission_energy` default is 0.35. */
  emissionEnergy?: number
}

/** Reactive uniforms of the pennant material. */
export interface PennantUniforms {
  /** Wrapped 120 s sim clock. */
  uTime: FloatUniform
  /** Tip sway amplitude in metres, pushed from apparent wind and heel. */
  uSway: FloatUniform
  /** Hoist-to-tip length in metres. */
  uFlagLength: FloatUniform
  /** Harmonic 211 of TAU / 120 s (11.047934). */
  uOmegaA: FloatUniform
  /** Harmonic 337 of TAU / 120 s (17.645279). */
  uOmegaB: FloatUniform
  /** Class accent colour. */
  uPennantColor: Vec3Uniform
  /** Class emission glow. */
  uEmissionColor: Vec3Uniform
  /** Emission scale. */
  uEmissionEnergy: FloatUniform
}

export interface PennantMaterial {
  material: MeshToonNodeMaterial
  uniforms: PennantUniforms
}

/**
 * Build the masthead pennant material.
 *
 * The vertex stage bends the tapered triangle along its length and publishes the hoist fraction
 * (`vTrail`) and the normalised across coordinate (`vAcross`) for the ink binding. The fragment
 * stage posts the accent in three toon steps, draws the ink binding with brass thread, and adds
 * the class glow through the emissive channel.
 */
export function createPennantMaterial(opts: PennantMaterialOptions = {}): PennantMaterial {
  const uTime = uniform(0)
  const uSway = uniform(opts.sway ?? 0.05)
  const uFlagLength = uniform(opts.flagLength ?? 1.6)
  const uOmegaA = uniform(OMEGA_A)
  const uOmegaB = uniform(OMEGA_B)
  const uEmissionEnergy = uniform(opts.emissionEnergy ?? 0.35)
  const uPennantColor = linearColor(opts.color ?? DEFAULT_COLOR)
  const uEmissionColor = linearColor(opts.glow ?? DEFAULT_GLOW)
  const uFogColor = linearColor(FOG_COLOR)

  // --- Vertex stage -----------------------------------------------------------------------
  // Everything derives from the undisplaced mesh: the ribbon is subdivided lengthwise, so the
  // quadratic fade is sampled rather than approximated.
  const p: Vec3Node = positionGeometry
  const trail = clamp(p.z.negate().div(max(uFlagLength, 0.001)), 0, 1)
  const fade = trail.mul(trail).mul(float(3).sub(trail.mul(2)))

  // Edge coordinate: the mesh height is 0.2 * length, so the half-height at `trail` is
  // 0.1 * length and the centreline drops 0.03 * length per unit trail. Normalising by the local
  // half-height makes the ink binding taper with the ribbon (the length cancels).
  const halfH = float(0.1).mul(uFlagLength).mul(float(1).sub(trail).max(0))
  const centreY = float(-0.03).mul(uFlagLength).mul(trail)
  const across = p.y.sub(centreY).div(max(halfH, 0.0001))

  // Wave A is the slow, heavy flap; wave B a faster shiver that grows toward the tip. Both
  // phases travel hoist -> tip with the wrapped sim clock, so the cloth never snaps.
  const phaseA = trail.mul(5.2).sub(uOmegaA.mul(uTime))
  const phaseB = trail.mul(11.0).sub(uOmegaB.mul(uTime)).add(1.7)
  const lift = float(0.7)
    .mul(sin(phaseA))
    .add(float(0.3).mul(sin(phaseB)))
  const side = float(0.45)
    .mul(cos(phaseA.add(0.9)))
    .add(
      float(0.18)
        .mul(cos(phaseB.add(0.4)))
        .mul(trail),
    )

  const positionNode = vec3(
    p.x.add(side.mul(uSway).mul(fade)),
    p.y.add(lift.mul(uSway).mul(fade)),
    p.z,
  )

  // Analytic normal of the bent ribbon. The sheet spans the length and height axes, so the
  // normal stays in the XZ plane and only the sideways slope bends it. Differentiate the whole
  // x displacement (side * fade) so the subdivided facets light as one smooth curve.
  const dSideA = float(-0.45)
    .mul(5.2)
    .mul(sin(phaseA.add(0.9)))
  const dSideB = float(-0.18)
    .mul(11.0)
    .mul(sin(phaseB.add(0.4)))
  const sideB = float(0.18).mul(cos(phaseB.add(0.4)))
  const dSide = dSideA.add(dSideB.mul(trail)).add(sideB)
  const dFade = float(6).mul(trail).mul(float(1).sub(trail))
  const dxTrail = uSway.mul(dSide.mul(fade).add(side.mul(dFade)))
  const localNormal = vec3(-1, 0, dxTrail.div(max(uFlagLength, 0.001)).negate()).normalize()

  const vTrail = varying(trail, 'vPennantTrail')
  const vAcross = varying(across, 'vPennantAcross')

  // --- Fragment stage ---------------------------------------------------------------------
  const n = flippedNormal()
  const key = clamp(dot(n, vec3(-0.42, 0.5, 0.76).normalize()), 0, 1)
  const band = floor(key.mul(3.5)).div(3)

  // Class accent in three steps: deep shade, mid cloth, lit face. The multipliers are neutral
  // so crimson, teal and charcoal all keep their hue; the only colour input is uPennantColor.
  const shade = uPennantColor.mul(vec3(0.46, 0.44, 0.46))
  const mid = uPennantColor.mul(vec3(0.8, 0.78, 0.82))
  const lit = mix(uPennantColor, vec3(1, 0.96, 0.92), 0.12)
  let cloth: Vec3Node = shade
  cloth = mix(cloth, mid, step(0.3, band))
  cloth = mix(cloth, lit, step(0.6, band))

  // The tip catches the light; the hoist sits in the mast's shadow.
  cloth = cloth.mul(mix(0.94, 1.06, vTrail))

  // Ink binding around the silhouette: both long edges plus the hoist and tip caps. The edge
  // threshold lives in the normalised across coordinate, which is anti-aliased against fwidth
  // so a distant pennant still shows a crisp dark edge instead of breaking into dots.
  const aa = max(fwidth(vAcross), 0.001)
  let ink: FloatNode = smoothstep(float(0.84).sub(aa), float(0.84).add(aa), abs(vAcross))
  const dHoist = vTrail.mul(uFlagLength)
  const dTip = float(1).sub(vTrail).mul(uFlagLength)
  const capW = max(0.032, float(0.02).mul(uFlagLength))
  const capAa = max(fwidth(dHoist), 0.0008)
  ink = max(ink, float(1).sub(smoothstep(capW.sub(capAa), capW.add(capAa), min(dHoist, dTip))))
  cloth = mix(cloth, INK, ink.mul(0.92))

  // One brass thread inside the binding ties the pennant to the timber-and-brass rig.
  const pin = float(1).sub(
    smoothstep(float(0.018).sub(aa), float(0.018).add(aa), abs(abs(vAcross).sub(0.76))),
  )
  cloth = mix(cloth, GOLD, pin.mul(float(1).sub(ink)).mul(0.8))

  // Keep the class's deeper emission glow, lifted a little on the shaded steps so the accent
  // survives against a bright sky. The tip's own lift is already in `cloth`.
  const emissive = uEmissionColor
    .mul(uEmissionEnergy)
    .mul(mix(1.4, 0.8, band))
    .add(cloth.mul(0.08))

  const material = new MeshToonNodeMaterial({ side: DoubleSide })
  material.positionNode = positionNode
  material.normalNode = transformNormalToView(localNormal)
  material.colorNode = cloth
  material.emissiveNode = emissive
  const model = new PennantLightingModel()
  material.setupLightingModel = (() => model) as unknown as typeof material.setupLightingModel
  // Godot's exponential depth fog, same colour and density as the scene's `#94cbe0` haze.
  material.setupFog = ((_builder: NodeBuilder, outputNode: Node): Node => {
    const out = outputNode as Node<'vec4'>
    const depth = (positionView as Vec3Node).z.negate().max(0)
    const factor = float(1).sub(depth.mul(-FOG_DENSITY).exp()).clamp(0, 1)
    return vec4(mix(out.rgb, uFogColor, factor), out.a)
  }) as typeof material.setupFog

  return {
    material,
    uniforms: {
      uTime,
      uSway,
      uFlagLength,
      uOmegaA,
      uOmegaB,
      uPennantColor,
      uEmissionColor,
      uEmissionEnergy,
    },
  }
}
