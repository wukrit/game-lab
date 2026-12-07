// Port of games/helm-lab/view.gd's environment block: the procedural sky dome, the shared
// linear-depth exponential fog and the sun constants every Helm Lab surface agrees on.
//
// Godot renders the sky with ProceduralSkyMaterial (LabRenderProfile.apply_hemisphere_ambient)
// and fogs it with Environment.FOG_MODE_EXPONENTIAL, a single exponential
// (`1 - exp(-density * distance)`) — not Three's squared FogExp2. Everything below therefore builds
// the fog by hand and leaves `scene.fog` alone: using FogExp2 here would square the density and
// read visibly denser at the 700 m horizon than the Godot build.
//
// Colours: Godot's `source_color` uniforms arrive as sRGB and the engine converts to linear in
// the shader. Three.js r187 already works in linear-sRGB, so `new Color(hex)` is the linear
// value and every uniform/node here is linear (no lab_color.gdshaderinc round trip).

import {
  acos,
  cameraPosition,
  clamp,
  float,
  mix,
  normalize,
  positionView,
  positionWorld,
  pow,
  step,
  uniform,
  vec3,
} from 'three/tsl'
import {
  BackSide,
  Color,
  MeshBasicNodeMaterial,
  type Node,
  type UniformNode,
  Vector3,
} from 'three/webgpu'

/** Godot `FOG_COLOR` (#94cbe0), the pale horizon haze. */
export const FOG_COLOR_HEX = 0x94cbe0
/** Godot `FOG_DENSITY`: thin enough that the 300-700 m archipelago still reads as land. */
export const FOG_DENSITY = 0.0012
/** Godot `SKY_COLOR` (#7ec8e3). */
export const SKY_COLOR_HEX = 0x7ec8e3
/** Godot `GROUND_AMBIENT` (#1b3b5c), the hemisphere fill's lower half. */
export const GROUND_AMBIENT_HEX = 0x1b3b5c
/** Godot `SUN_COLOR` (#fff1d4), the low warm tropical sun. */
export const SUN_COLOR_HEX = 0xfff1d4
/** Godot `_sun.light_energy`. */
export const SUN_ENERGY = 1.12
/** Normalised `(70, 46, 52)`: view.gd aims the sun from that world position at the origin. */
export const SUN_DIR: readonly [number, number, number] = [0.7098, 0.4664, 0.5272]

/**
 * Godot `sky_energy_multiplier` / `ground_energy_multiplier`, which view.gd passes as the
 * `energy` argument to `LabRenderProfile.apply_hemisphere_ambient`. Godot multiplies the dome by
 * this before tonemapping, so the dome is not the raw #7ec8e3.
 */
export const SKY_ENERGY = 0.34
/** Godot `fog_light_energy`, which dims the haze toward a mid sea-blue. */
export const FOG_LIGHT_ENERGY = 0.78
/** Godot `fog_sky_affect`: the sky pass blends its own colour toward the fog light colour. */
export const FOG_SKY_AFFECT = 0.35

/** ProceduralSkyMaterial defaults (view.gd leaves both at the Godot defaults). */
const SKY_CURVE = 0.15
const GROUND_CURVE = 0.02
/** ProceduralSkyMaterial's sky/ground horizon tints, applied in linear space like Color.lerp. */
const SKY_HORIZON_MIX = 0.22
const GROUND_HORIZON_MIX = 0.18
const HALF_PI = Math.PI * 0.5

/** Linear working-space copy of an sRGB hex constant (Three's `Color` already converts). */
export function linearColor(hex: number): Vector3 {
  const color = new Color(hex)
  return new Vector3(color.r, color.g, color.b)
}

/** A per-material linear fog colour + density pair. */
export interface FogUniforms {
  readonly color: UniformNode<'vec3'>
  readonly density: UniformNode<'float'>
}

/**
 * The fog uniforms shared by every fogged Helm Lab surface. `color` holds Godot's
 * `fog_light_color * fog_light_energy` so the haze matches the sky dome's own blend.
 */
export function createFogUniforms(density: number = FOG_DENSITY): FogUniforms {
  return {
    color: uniform(linearColor(FOG_COLOR_HEX).multiplyScalar(FOG_LIGHT_ENERGY)),
    density: uniform(density),
  }
}

/**
 * Exponential fog in linear view depth: `1 - exp(-density * depth)`, mixed in linear space.
 *
 * `depth` is the fragment's linear view depth (`positionView.z.negate()`), the same convention the
 * Godot hull-ink pass uses (`v_depth = -view_pos.z`). Godot's own scene fog is exponential in the
 * radial `length(vertex)`; Helm Lab standardises on view depth so every ported surface agrees.
 * Do NOT swap this for `densityFogFactor` or `FogExp2`: both square the density and read far
 * denser at the 700 m horizon.
 */
export function applyLinearDepthFog(
  rgbNode: Node<'vec3'>,
  fogColorUniform: Node<'vec3'>,
  fogDensityUniform: Node<'float'>,
): Node<'vec3'> {
  const depth = positionView.z.negate()
  const amount = float(1).sub(depth.mul(fogDensityUniform).negate().exp())
  return mix(rgbNode, fogColorUniform, amount)
}

export interface SkyDomeOptions {
  /** Multiplies the dome before tonemapping; defaults to Godot's 0.34 sky energy. */
  energy?: number
  /** Sky zenith colour (sRGB hex). */
  skyColor?: number
  /** Ground/below-horizon colour (sRGB hex). */
  groundColor?: number
  /** Horizon haze colour (sRGB hex). */
  fogColor?: number
  /** The dome's uniform blend toward the fog light colour; Godot's `fog_sky_affect`. */
  fogSkyAffect?: number
}

/**
 * Analytic stand-in for Godot's ProceduralSkyMaterial, for a camera-centred sphere rendered with
 * `BackSide` behind the scene.
 *
 * The gradient is the engine's own: with `v_angle = acos(dir.y)` and
 * `c = 1 - v_angle / (PI/2)`, the sky ramp is
 * `mix(sky_horizon, sky_top, clamp(1 - pow(1 - c, 1/sky_curve), 0, 1))` and the ground ramp uses
 * `c' = (v_angle - PI/2) / (PI/2)` with `ground_horizon`/`ground_bottom`. The two halves meet at
 * `step(0, dir.y)`, exactly like the sky shader, and `sun_angle_max = 0` means there is no sun
 * disc — the view.gd sun is the DirectionalLight only.
 *
 * The fog blend is uniform across the dome, as in Godot's sky pass (`fog.a` is 1 there, scaled by
 * `fog_sky_affect`); it reads as horizon haze because the dome's own gradient already deepens
 * overhead. Fog is disabled on the material, so the dome is never fogged twice.
 */
export function createSkyDomeMaterial(options: SkyDomeOptions = {}): MeshBasicNodeMaterial {
  const energy = options.energy ?? SKY_ENERGY
  const skyTop = linearColor(options.skyColor ?? SKY_COLOR_HEX)
  const groundBottom = linearColor(options.groundColor ?? GROUND_AMBIENT_HEX)
  const fogLight = linearColor(options.fogColor ?? FOG_COLOR_HEX).multiplyScalar(FOG_LIGHT_ENERGY)
  const fogSkyAffect = options.fogSkyAffect ?? FOG_SKY_AFFECT

  const skyHorizon = skyTop.clone().lerp(groundBottom, SKY_HORIZON_MIX)
  const groundHorizon = groundBottom.clone().lerp(skyTop, GROUND_HORIZON_MIX)

  // The dome is drawn from the camera, so the fragment's world position minus the camera
  // position is the exact view ray (Godot's EYEDIR). Works for any dome radius or centring.
  const dir = normalize(positionWorld.sub(cameraPosition))
  const vAngle = acos(clamp(dir.y, -1, 1))
  const c = float(1).sub(vAngle.div(HALF_PI))

  const skyRamp = clamp(float(1).sub(pow(float(1).sub(c), float(1).div(SKY_CURVE))), 0, 1)
  const groundRamp = clamp(
    float(1).sub(pow(float(1).sub(vAngle.sub(HALF_PI).div(HALF_PI)), float(1).div(GROUND_CURVE))),
    0,
    1,
  )

  const sky = mix(
    vec3(skyHorizon.x, skyHorizon.y, skyHorizon.z),
    vec3(skyTop.x, skyTop.y, skyTop.z),
    skyRamp,
  )
  const ground = mix(
    vec3(groundHorizon.x, groundHorizon.y, groundHorizon.z),
    vec3(groundBottom.x, groundBottom.y, groundBottom.z),
    groundRamp,
  )

  const dome = mix(ground, sky, step(0, dir.y)).mul(energy)
  const colorNode = mix(dome, vec3(fogLight.x, fogLight.y, fogLight.z), fogSkyAffect)

  const material = new MeshBasicNodeMaterial({ side: BackSide, depthWrite: false, fog: false })
  material.colorNode = colorNode
  return material
}
