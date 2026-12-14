// Port of games/helm-lab/view.gd's environment block: the shared linear-depth exponential fog
// and the sun/sky constants every Helm Lab surface agrees on (the dome itself now lives in
// `sky.ts`, which owns the stylized procedural sky).
//
// Godot renders the sky with ProceduralSkyMaterial (LabRenderProfile.apply_hemisphere_ambient)
// and fogs it with Environment.FOG_MODE_EXPONENTIAL, a single exponential
// (`1 - exp(-density * distance)`) — not Three's squared FogExp2. Everything below therefore builds
// the fog by hand. The view sets scene.fog to enable the material hook. Custom surfaces
// share a density and use a lighter touch within 42 m to preserve the ship silhouette.
//
// Colours: Godot's `source_color` uniforms arrive as sRGB and the engine converts to linear in
// the shader. Three.js r187 already works in linear-sRGB, so `new Color(hex)` is the linear
// value and every uniform/node here is linear (no lab_color.gdshaderinc round trip).

import { float, mix, positionView, smoothstep, uniform, vec4 } from 'three/tsl'
import { Color, type Node, type NodeMaterial, type UniformNode, Vector3 } from 'three/webgpu'

/** Pale horizon haze shared by the sky, sea, islands and rig. */
export const FOG_COLOR_HEX = 0xb4e5f5
/** Godot `FOG_DENSITY`: thin enough that the 300-700 m archipelago still reads as land. */
export const FOG_DENSITY = 0.00091
/** Cool skylight on the upper hemisphere. */
export const SKY_COLOR_HEX = 0x9ddafa
/** Reflected ocean light on the lower hemisphere. */
export const GROUND_AMBIENT_HEX = 0x456581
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
export const FOG_LIGHT_ENERGY = 0.92
/** Godot `fog_sky_affect`: the sky pass blends its own colour toward the fog light colour. */
export const FOG_SKY_AFFECT = 0.35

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
  // Keep the ship legible in mist even when the chase camera pulls back.
  const near = smoothstep(0, 42, depth).mul(0.65).add(0.35)
  const amount = float(1).sub(depth.mul(fogDensityUniform).mul(near).negate().exp())
  return mix(rgbNode, fogColorUniform, amount)
}

/** Keep the alpha of translucent materials while using the same haze as the horizon. */
export function createSurfaceFog(fog = createFogUniforms()): NodeMaterial['setupFog'] {
  return (_builder, output) => {
    const out = output as Node<'vec4'>
    return vec4(applyLinearDepthFog(out.rgb, fog.color, fog.density), out.a)
  }
}
