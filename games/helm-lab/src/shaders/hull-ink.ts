// Port of games/helm-lab/shaders/hull_ink.gdshader to Three.js r187 TSL.
//
// One inverted-hull pass behind the player's hull, the target hulk and the beached wreck: an
// unlit back-face shell pushed out by a couple of buffer pixels, painted marine ink and mixed
// with the same linear-depth fog as every other Helm Lab surface. Rigging, oars, terrain and
// thin props stay single-pass.
//
// The hull mesh is flat-shaded (every triangle owns its vertices), so extruding along `normalLocal`
// would split duplicated vertices at every hard edge and crack the outline. Each vertex instead
// moves along `normalize(positionLocal - uHullCentre)`, a smooth position-derived direction, so
// vertices that share a position also share a direction by construction.
//
// Width is requested in CSS pixels and converted to metres at the vertex depth, matching the HUD's
// sizing (`pixelRatio` turns CSS pixels into the buffer pixels the projection expects). Three's
// view space is right-handed with -Z forward, so `viewPos.z.negate()` is positive depth and no
// Y-flip correction is needed the way Godot Compatibility needed `abs(PROJECTION_MATRIX[1][1])`.
//
// The engine fog pass is disabled and mixed manually, exactly like Godot's `fog_disabled` ink
// pass, so the band is never fogged twice.

import {
  cameraProjectionMatrix,
  clamp,
  float,
  mix,
  modelViewMatrix,
  normalLocal,
  positionLocal,
  select,
  transformNormalToView,
  uniform,
  varying,
  vec3,
  vec4,
  viewportSize,
} from 'three/tsl'
import { BackSide, Color, MeshBasicNodeMaterial, type UniformNode, Vector3 } from 'three/webgpu'
import { FOG_COLOR_HEX, FOG_DENSITY } from './fog.ts'

/** Caulked/marine ink (#141f26), the same value the plank seams blend toward. */
export const INK_COLOR_HEX = 0x141f26

/**
 * Refuse to collapse below 2 mm or smear above 8 cm, whichever projection a caller ends up with.
 * These are the Godot shader's own clamps, in metres.
 */
const MIN_WIDTH_M = 0.002
const MAX_WIDTH_M = 0.08
/** Broader than the hull's own scale, but `offset` is a normalised direction, so this is exact. */
const MIN_OUTWARD_OFFSET = 1e-4

export interface HullInkOptions {
  /** Y of the hull's extrusion centre in the hull mesh's local space (Godot `u_hull_centre`). */
  hullCentreY?: number
  /** Outline width in CSS pixels; multiply by `pixelRatio` for the buffer width. */
  outlinePx?: number
  /** Device pixel ratio used to turn CSS pixels into buffer pixels. Defaults to 1. */
  pixelRatio?: number
  /** Ink colour (sRGB hex / CSS string / `Color`). Defaults to #141f26. */
  ink?: number | string | Color
  /** Fog haze colour (sRGB hex / CSS string / `Color`). Defaults to #94cbe0. */
  fogColor?: number | string | Color
  /** Fog density; defaults to `FOG_DENSITY`. */
  fogDensity?: number
  /** Instance / vertex colours multiply the ink when set. */
  vertexColors?: boolean
}

export interface HullInkUniforms {
  /** Extrusion centre in local space; move it with the hull's hull-centre edit. */
  readonly hullCentre: UniformNode<'vec3'>
  /** Outline width in buffer pixels. */
  readonly outlinePx: UniformNode<'float'>
  /** Fog haze colour, linear. */
  readonly fogColor: UniformNode<'vec3'>
  /** Fog density. */
  readonly fogDensity: UniformNode<'float'>
}

export interface HullInkHandle {
  readonly material: MeshBasicNodeMaterial
  readonly uniforms: HullInkUniforms
  /** Live resize: width in CSS pixels (scaled by the handle's pixel ratio). */
  setOutlinePx(pixels: number): void
  /** Live preset update: rebuild the extrusion centre from a hull-centre height. */
  setHullCentreY(y: number): void
  dispose(): void
}

function rgbOf(value: number | string | Color): [number, number, number] {
  const color = value instanceof Color ? value : new Color(value)
  return [color.r, color.g, color.b]
}

/**
 * Build the selective hull-ink material.
 *
 * The material is `BackSide` with depth write on, so only the pushed-out back shell survives the
 * depth test against the real hull and the visible band is the silhouette rim.
 */
export function createHullInkMaterial(options: HullInkOptions = {}): HullInkHandle {
  const pixelRatio = options.pixelRatio ?? 1
  const uniforms: HullInkUniforms = {
    hullCentre: uniform(new Vector3(0, options.hullCentreY ?? 0, 0)),
    outlinePx: uniform((options.outlinePx ?? 2) * pixelRatio),
    fogColor: uniform(new Vector3(...rgbOf(options.fogColor ?? FOG_COLOR_HEX))),
    fogDensity: uniform(options.fogDensity ?? FOG_DENSITY),
  }

  const material = new MeshBasicNodeMaterial({
    side: BackSide,
    depthWrite: true,
    fog: false,
    vertexColors: options.vertexColors ?? false,
  })

  // --- Vertex: expand radially from the hull centre, in view space ------------------------
  const viewPos = modelViewMatrix.mul(vec4(positionLocal, 1)).xyz
  const offset = positionLocal.sub(uniforms.hullCentre)
  const outward = select(
    offset.length().greaterThan(MIN_OUTWARD_OFFSET),
    offset.normalize(),
    normalLocal.normalize(),
  )
  const viewDir = transformNormalToView(outward).normalize()

  // Metres per buffer pixel at this depth. P[1][1] is pulled out of the projection matrix by
  // multiplying its second basis column, which keeps the types plain (TSL r187 has no `element()`
  // chaining on mat4).
  const projectionScale = cameraProjectionMatrix.mul(vec4(vec3(0, 1, 0), 0)).y.abs()
  const metresPerPixel = float(2)
    .mul(viewPos.z.negate().max(0.1))
    .div(projectionScale.mul(viewportSize.y))
  const width = clamp(uniforms.outlinePx.mul(metresPerPixel), MIN_WIDTH_M, MAX_WIDTH_M)

  // Writing the clip-space position bypasses the default model-view-projection of `positionLocal`,
  // so the expansion above is the whole transform.
  material.vertexNode = cameraProjectionMatrix.mul(vec4(viewPos.add(viewDir.mul(width)), 1))

  // --- Fragment: flat ink, fogged exactly once --------------------------------------------
  const depth = varying(viewPos.z.negate(), 'vInkDepth')
  const fogAmount = float(1).sub(depth.mul(uniforms.fogDensity).negate().exp()).clamp(0, 1)
  const inkNode = vec3(...rgbOf(options.ink ?? INK_COLOR_HEX))
  material.colorNode = mix(inkNode, uniforms.fogColor, fogAmount)

  return {
    material,
    uniforms,
    setOutlinePx(pixels: number): void {
      uniforms.outlinePx.value = pixels * pixelRatio
    },
    setHullCentreY(y: number): void {
      uniforms.hullCentre.value.set(0, y, 0)
    },
    dispose(): void {
      material.dispose()
    },
  }
}
