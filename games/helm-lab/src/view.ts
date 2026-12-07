// Helm Lab Three.js r187 WebGPU/TSL view: the scene, lighting, ocean, archipelago, Forma ships,
// sails, pennants, wake, oars, debug gizmos and camera rig.
//
// Ownership contract (see assets/forma-assets.ts, world/island-builder.ts and
// world/ocean-surface.ts): geometries returned by the shared caches are permanent and are NEVER
// disposed by a view. Only this view's own geometries (sky dome, sail cloths, rigging) and all of
// this view's materials live in its ResourceScope, plus the wake/oars/light handles that own GPU
// buffers of their own. That is what keeps the 3x reset leak check flat.
//
// The scene fog is a `FogExp2`: Three only builds a scene fog node when `scene.fog` is set, which
// is what makes r187 call `setupFog()` on every custom node material. Each custom material
// overrides that hook with the exact Godot linear-depth curve `1 - exp(-depth * 0.0012)`.

import { ResourceScope, type ShadowQuality } from '@lab/core'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import {
  type BufferGeometry,
  Color,
  CylinderGeometry,
  DirectionalLight,
  DynamicDrawUsage,
  FogExp2,
  Group,
  HemisphereLight,
  InstancedMesh,
  type Material,
  Matrix4,
  Mesh,
  MeshBasicNodeMaterial,
  type Object3D,
  type PerspectiveCamera,
  Quaternion,
  Scene,
  SphereGeometry,
  SRGBColorSpace,
  Vector3,
} from 'three/webgpu'
import {
  type FormaAssetKey,
  getHullVertices,
  getMergedFitting,
  getMergedGroups,
} from './assets/forma-assets.ts'
import {
  bowSprayAnchor,
  bowspritTip,
  deckY,
  hullMatrix,
  hullSideAt,
  hullTransform,
  mastFat,
  mastLayout,
  presetId,
  quarterdeck,
  rudderTransform,
  sweepHalfWidth,
  wheelPivot,
} from './assets/forma-layout.ts'
import {
  buildHeadsailGeometry,
  buildHeadsails,
  buildPennantGeometry,
  buildSquareSailGeometry,
  type HeadsailSpec,
  headsailSideForWind,
} from './assets/headsail-layout.ts'
import { accent, bandA, bandB, emission, headsails, SAIL_CANVAS } from './assets/sail-palette.ts'
import { CAMERA_PRESETS, type CameraPreset, HelmCameraRig } from './camera.ts'
import { createHelmDebugGizmos } from './debug-gizmos.ts'
import { type CelMaterialHandle, createCelMaterial, type PlankMode } from './shaders/cel-surface.ts'
import {
  createSkyDomeMaterial,
  FOG_COLOR_HEX,
  FOG_DENSITY,
  GROUND_AMBIENT_HEX,
  SKY_COLOR_HEX,
  SUN_COLOR_HEX,
  SUN_ENERGY,
} from './shaders/fog.ts'
import { createHullInkMaterial, type HullInkHandle } from './shaders/hull-ink.ts'
import { createOceanMaterial } from './shaders/ocean.ts'
import { createPennantMaterial } from './shaders/pennant.ts'
import { createSailMaterial, type SailMaterial } from './shaders/sail.ts'
import { createWakeMaterial } from './shaders/wake.ts'
import { normalizedDistance } from './sim/island-shape.ts'
import { clamp, moveToward, radToDeg, smoothstep } from './sim/math.ts'
import type { ShipPresetId, Telemetry } from './sim/types.ts'
import { buildWaveShaderPayload, effectiveSeaState, wrapTime } from './sim/waves.ts'
import type { HelmWorld } from './sim/world.ts'
import { IslandBuilder, landmarkPadRadius } from './world/island-builder.ts'
import { getOceanGeometry, snapOceanOrigin } from './world/ocean-surface.ts'
import { createSweepOars } from './world/sweep-oars.ts'
import { createWakeFx } from './world/wake-fx.ts'

export { CAMERA_PRESETS, type CameraPreset }

export interface HelmViewOptions {
  shadowQuality?: ShadowQuality
  pixelRatio?: number
}

export interface HelmView {
  readonly scene: Scene
  readonly camera: PerspectiveCamera
  sync(
    world: HelmWorld,
    alpha: number,
    frameDt: number,
    orbitActive: boolean,
    paused: boolean,
  ): void
  advanceEffects(world: HelmWorld, dt: number): void
  setPlankShading(enabled: boolean): void
  setGizmosVisible(visible: boolean): void
  getGizmosVisible(): boolean
  setCameraPreset(preset: CameraPreset): void
  getCameraPreset(): CameraPreset
  snapCamera(world: HelmWorld): void
  orbitCamera(deltaX: number, deltaY: number): void
  resize(width: number, height: number, pixelRatio?: number): void
  dispose(): void
}

/** Sun position from `view.gd` (`Vector3(70, 46, 52)`), world units from the ship. */
const SUN_OFFSET = new Vector3(70, 46, 52)
/** Shadows follow a 2 m lattice, crisp enough not to swim across the 1.5 km archipelago. */
const SHADOW_SNAP = 2
/** Main shadow frustum; the sun sits ~100 m away, so near/far bracket the ship. */
const SHADOW_HALF_EXTENT = 55
const SHADOW_NEAR = 1
const SHADOW_FAR = 260
const SHADOW_NORMAL_BIAS = 0.04
const SHADOW_BIAS = -0.0005
const SHADOW_MAP_HIGH = 2048
const SHADOW_MAP_LOW = 1024

const SHIP_SHADOW_CASTERS = new Set([
  'hull',
  'hull_dark',
  'hull_light',
  'trim',
  'deck_light',
  'deck_dark',
  'mast_wood',
])
const MODEL_SHADOW_CASTERS = new Set([
  'stone',
  'timber',
  'roof',
  'red',
  'white',
  'hull',
  'hulk_timber',
  'hulk_deck',
  'hulk_spar',
  'wreck_timber',
  'wreck_rib',
  'wreck_deck',
])
const PLANKED_MATERIALS = new Set([
  'hull',
  'hull_dark',
  'hull_light',
  'deck_light',
  'deck_dark',
  'trim',
  'mast_wood',
  'timber',
])

const FORMA_ALBEDO: Record<string, string> = {
  hull: '#9a6a37',
  timber: '#8f6236',
  deck_light: '#c99a5e',
  deck_dark: '#a97a45',
  trim: '#6b4a2c',
  brass: '#dcb45a',
  mast_wood: '#8f6236',
  port_dark: '#1a191d',
  iron: '#3f4247',
  glass: '#a8d8e8',
  window: '#2a4a55',
  lamp: '#ffd15c',
  rope: '#b09a73',
  stone: '#a89a80',
  white: '#f2f6f8',
  red: '#d23a4a',
  green: '#2f8f5b',
  leaf: '#2f6a2f',
  frond: '#3d8535',
  trunk: '#7f5b38',
  rock: '#7a766b',
  driftwood: '#8a7a66',
  tuft: '#9a9a4a',
  roof: '#5c3324',
  flag: '#141416',
  hulk_timber: '#5c4530',
  hulk_deck: '#6b5238',
  hulk_spar: '#5a4029',
  hulk_iron: '#3a3d40',
  hulk_dark: '#151a1d',
  wreck_timber: '#6b4f33',
  wreck_rib: '#7a5c3d',
  wreck_deck: '#5a422c',
  wreck_spar: '#5c3f26',
  wreck_weed: '#2e5a2c',
  paint: '#d9a21b',
  metal: '#c7ced4',
}

const PRESET_HULL_PALETTE: Record<string, Record<string, string>> = {
  sloop: { hull: '#8a5730', hull_dark: '#3f2818', hull_light: '#d8bd86' },
  brigantine: { hull: '#a97538', hull_dark: '#342416', hull_light: '#d8b05c' },
  galleon: { hull: '#94622b', hull_dark: '#221a13', hull_light: '#d09a3e' },
}

const ONE = new Vector3(1, 1, 1)
const UP = new Vector3(0, 1, 0)
const BACKWARD = new Vector3(0, 0, -1)
const HEADSHEET_SWEEP_SECONDS = 0.45
const OAR_OARPORT_PREFIX = 'oarport_ring_'

interface PlankProfile {
  mode: PlankMode
  strength: number
  width: number
  length: number
  sheerCurve: number
  seamDarkness: number
  bevelStrength: number
  toneVariation: number
}

function plankProfile(materialName: string, shipLength: number): PlankProfile {
  const length = Math.max(shipLength, 1)
  if (materialName === 'hull' || materialName === 'hull_light' || materialName === 'hull_dark') {
    return {
      mode: 1,
      strength: 1,
      width: 0.24,
      length: 2.8,
      sheerCurve: 0.2 / Math.max(0.25 * length * length, 0.25),
      seamDarkness: 0.52,
      bevelStrength: 0.22,
      toneVariation: 0.065,
    }
  }
  if (materialName === 'deck_light' || materialName === 'deck_dark') {
    return {
      mode: 2,
      strength: 1,
      width: 0.2715,
      length: 2.2,
      sheerCurve: 0,
      seamDarkness: 0.44,
      bevelStrength: 0.16,
      toneVariation: 0.055,
    }
  }
  if (materialName === 'trim' || materialName === 'mast_wood' || materialName === 'timber') {
    return {
      mode: 3,
      strength: 0.75,
      width: 0.18,
      length: 2,
      sheerCurve: 0,
      seamDarkness: 0.25,
      bevelStrength: 0.1,
      toneVariation: 0.045,
    }
  }
  return {
    mode: 0,
    strength: 0,
    width: 0.24,
    length: 2.6,
    sheerCurve: 0,
    seamDarkness: 0.55,
    bevelStrength: 0.18,
    toneVariation: 0.065,
  }
}

interface FormaMaterialOptions {
  colorOverride?: string
  applyPlanks?: boolean
  shipLength?: number
  waterlineY?: number
  waterlineWidth?: number
}

interface BuoyEntry {
  readonly mesh: InstancedMesh
  readonly slot: number
}

interface RigSegment {
  readonly a: Vector3
  readonly b: Vector3
  readonly radius: number
}

function shadowSettings(quality: ShadowQuality | undefined): { cast: boolean; mapSize: number } {
  if (quality === 'off') return { cast: false, mapSize: SHADOW_MAP_HIGH }
  if (quality === 'low' || quality === 'med') return { cast: true, mapSize: SHADOW_MAP_LOW }
  return { cast: true, mapSize: SHADOW_MAP_HIGH }
}

function clampPixelRatio(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value) || value <= 0) return 1
  return Math.min(Math.max(value, 0.5), 3)
}

/** Compose one world matrix from a `BodyPose`-shaped object without allocating. */
function composePose(
  pose: {
    pos: { x: number; y: number; z: number }
    quat: { x: number; y: number; z: number; w: number }
  },
  target: Matrix4,
  position: Vector3,
  quaternion: Quaternion,
): Matrix4 {
  position.set(pose.pos.x, pose.pos.y, pose.pos.z)
  quaternion.set(pose.quat.x, pose.quat.y, pose.quat.z, pose.quat.w)
  return target.compose(position, quaternion, ONE)
}

function linearFromSrgb(r: number, g: number, b: number): Color {
  return new Color().setRGB(r, g, b, SRGBColorSpace)
}

/**
 * Build the complete helm-lab view for one `HelmWorld`. The caller owns the result and must
 * `dispose()` it before dropping the world. All shared Forma / island / ocean geometries stay
 * alive across resets by design.
 */
export function createHelmView(world: HelmWorld, options: HelmViewOptions = {}): HelmView {
  const scope = new ResourceScope()
  const scene = new Scene()
  scene.background = new Color(FOG_COLOR_HEX)
  scene.fog = new FogExp2(FOG_COLOR_HEX, FOG_DENSITY)

  const config = world.config
  const scenario = world.scenario
  const preset = presetId(config)
  const length = Math.max(1, config.hull_length)
  const beam = Math.max(0.5, config.hull_beam)
  const draft = Math.max(0.2, config.hull_draft)
  const deck = deckY(config)
  const selectedPreset: ShipPresetId = preset
  const hullVerts = getHullVertices(selectedPreset)
  let pixelRatio = clampPixelRatio(options.pixelRatio)

  const materialCache = new Map<string, Material>()
  const plankHandles: CelMaterialHandle[] = []
  const inkHandles: HullInkHandle[] = []
  let plankShadingEnabled = true

  const trackMaterial = (material: Material): Material => scope.trackMaterial(material)

  const formaMaterial = (materialName: string, opts: FormaMaterialOptions = {}): Material => {
    if (materialName === 'lamp') {
      const key = 'lamp'
      const cached = materialCache.get(key)
      if (cached !== undefined) return cached
      const lamp = new MeshBasicNodeMaterial({ color: '#ffd15c' })
      lamp.color.multiplyScalar(1.35)
      trackMaterial(lamp)
      materialCache.set(key, lamp)
      return lamp
    }

    const baseColor = opts.colorOverride ?? FORMA_ALBEDO[materialName] ?? '#b8b8b8'
    const applyPlanks = opts.applyPlanks === true && PLANKED_MATERIALS.has(materialName)
    const profile = plankProfile(materialName, opts.shipLength ?? length)
    const waterlineY = opts.waterlineY ?? -1000
    const waterlineWidth = opts.waterlineWidth ?? 0
    const key = [
      materialName,
      baseColor,
      applyPlanks ? 'planks' : 'flat',
      profile.mode,
      (opts.shipLength ?? length).toFixed(2),
      waterlineY.toFixed(3),
      waterlineWidth.toFixed(3),
    ].join('|')
    const cached = materialCache.get(key)
    if (cached !== undefined) return cached

    let specular = 0
    let shininess = 18
    let bandFloor = 0.08
    if (materialName === 'brass') {
      specular = 0.85
      shininess = 26
    } else if (materialName === 'iron' || materialName === 'metal') {
      specular = 0.35
      shininess = 14
    } else if (materialName === 'glass') {
      specular = 0.9
      shininess = 40
    } else if (materialName === 'hull') {
      specular = 0.06
      shininess = 22
    } else if (materialName === 'stone') {
      bandFloor = 0.06
    }

    const handle = createCelMaterial({
      albedo: baseColor,
      bandFloor,
      bandStep: 0.3,
      specular,
      shininess,
      plankMode: applyPlanks ? profile.mode : 0,
      plankStrength: profile.strength,
      plankWidth: profile.width,
      plankLength: profile.length,
      sheerCurve: profile.sheerCurve,
      seamDarkness: profile.seamDarkness,
      bevelStrength: profile.bevelStrength,
      toneVariation: profile.toneVariation,
      waterlineY,
      waterlineWidth,
    })
    trackMaterial(handle.material)
    if (applyPlanks && profile.mode !== 0) {
      handle.setPlankStrength(plankShadingEnabled ? 1 : 0)
      plankHandles.push(handle)
    }
    materialCache.set(key, handle.material)
    return handle.material
  }

  // --- Sky & lights ---------------------------------------------------------------------

  const skyGeometry = scope.track(new SphereGeometry(900, 24, 16))
  const skyMaterial = scope.trackMaterial(createSkyDomeMaterial())
  const sky = new Mesh(skyGeometry, skyMaterial)
  sky.frustumCulled = false
  sky.renderOrder = -10
  scene.add(sky)

  const sunQuality = shadowSettings(options.shadowQuality)
  const sun = new DirectionalLight(SUN_COLOR_HEX, SUN_ENERGY)
  sun.position.copy(SUN_OFFSET)
  sun.castShadow = sunQuality.cast
  sun.shadow.mapSize.set(sunQuality.mapSize, sunQuality.mapSize)
  sun.shadow.camera.near = SHADOW_NEAR
  sun.shadow.camera.far = SHADOW_FAR
  sun.shadow.camera.left = -SHADOW_HALF_EXTENT
  sun.shadow.camera.right = SHADOW_HALF_EXTENT
  sun.shadow.camera.top = SHADOW_HALF_EXTENT
  sun.shadow.camera.bottom = -SHADOW_HALF_EXTENT
  sun.shadow.normalBias = SHADOW_NORMAL_BIAS
  sun.shadow.bias = SHADOW_BIAS
  sun.shadow.camera.updateProjectionMatrix()
  scene.add(sun)
  scene.add(sun.target)
  scope.trackObject(sun)

  const hemisphere = new HemisphereLight(SKY_COLOR_HEX, GROUND_AMBIENT_HEX, 0.34)
  scene.add(hemisphere)
  scope.trackObject(hemisphere)

  // --- Ocean ----------------------------------------------------------------------------

  const seaState = effectiveSeaState(scenario.seaState, config.sea_state_override)
  const oceanMat = createOceanMaterial()
  oceanMat.applyWavePayload(buildWaveShaderPayload(seaState))
  trackMaterial(oceanMat.material)
  const ocean = new Mesh(getOceanGeometry(), oceanMat.material)
  ocean.castShadow = false
  ocean.receiveShadow = true
  ocean.frustumCulled = false
  scene.add(ocean)
  oceanMat.uniforms.uFoamGate.value = clamp((seaState - 0.35) / 1.4, 0.15, 1.4)

  let lastGridX = Number.NaN
  let lastGridZ = Number.NaN
  let lastSeaState = seaState
  const initialPose = world.getHullRenderPose(1)
  const initialOrigin = snapOceanOrigin(initialPose.pos.x, initialPose.pos.z)
  ocean.position.set(initialOrigin.x, 0, initialOrigin.z)
  oceanMat.uniforms.uGridOrigin.value.set(initialOrigin.x, initialOrigin.z)
  oceanMat.applyCoastalSpecs(scenario.islands, scenario.shoals, {
    x: initialOrigin.x,
    z: initialOrigin.z,
  })
  lastGridX = initialOrigin.x
  lastGridZ = initialOrigin.z

  // --- Archipelago: island terrain + landmark pads --------------------------------------

  const builders = scenario.islands.map((island) => new IslandBuilder(island))
  const pads = new Map<string, number>()
  for (const landmark of scenario.landmarks) {
    if (landmark.kind === 'jetty') continue
    const index = scenario.islands.findIndex(
      (island) =>
        normalizedDistance(island, landmark.pos.x, landmark.pos.z) <= island.radius * 1.05,
    )
    if (index < 0) continue
    const builder = builders[index]
    if (builder === undefined) continue
    const local = {
      x: landmark.pos.x - builder.island.pos.x,
      y: landmark.pos.z - builder.island.pos.z,
    }
    pads.set(landmark.id, builder.addPlateau(local, landmarkPadRadius(landmark.kind)))
  }

  const terrainMaterial = trackMaterial(
    createCelMaterial({
      albedo: '#ffffff',
      vertexColors: true,
      bandFloor: 0.06,
      bandStep: 0.3,
    }).material,
  )
  for (let index = 0; index < builders.length; index++) {
    const builder = builders[index]
    if (builder === undefined) continue
    const geometry = builder.buildMesh()
    const mesh = new Mesh(geometry, terrainMaterial)
    mesh.position.set(builder.island.pos.x, 0, builder.island.pos.z)
    mesh.castShadow = true
    mesh.receiveShadow = true
    scene.add(mesh)
  }

  const attachHullInk = (parent: Mesh, geometry: BufferGeometry): void => {
    geometry.computeBoundingBox()
    const box = geometry.boundingBox
    const centreY = box === null ? 0 : (box.min.y + box.max.y) * 0.5
    const ink = createHullInkMaterial({ hullCentreY: centreY, outlinePx: 2, pixelRatio })
    trackMaterial(ink.material)
    inkHandles.push(ink)
    const inkMesh = new Mesh(geometry, ink.material)
    inkMesh.castShadow = false
    inkMesh.receiveShadow = false
    parent.add(inkMesh)
  }

  const addFormaModel = (
    parent: Object3D,
    assetKey: FormaAssetKey,
    modelOptions: {
      scale?: Vector3
      position?: Vector3
      rotation?: Vector3
      ink?: boolean
    } = {},
  ): void => {
    const groups = getMergedGroups(assetKey)
    const scale = modelOptions.scale ?? ONE
    const position = modelOptions.position
    const rotation = modelOptions.rotation
    for (const [materialName, geometry] of groups) {
      const mesh = new Mesh(geometry, formaMaterial(materialName))
      if (position !== undefined) mesh.position.copy(position)
      if (rotation !== undefined) mesh.rotation.set(rotation.x, rotation.y, rotation.z)
      mesh.scale.copy(scale)
      mesh.castShadow = MODEL_SHADOW_CASTERS.has(materialName)
      mesh.receiveShadow = true
      parent.add(mesh)
      if (modelOptions.ink === true && materialName.includes('timber')) {
        attachHullInk(mesh, geometry)
      }
    }
  }

  for (const landmark of scenario.landmarks) {
    const root = new Group()
    const ground = pads.get(landmark.id) ?? 0
    root.position.set(landmark.pos.x, landmark.kind === 'jetty' ? 0 : ground, landmark.pos.z)
    root.rotation.y = landmark.yaw
    scene.add(root)
    if (landmark.kind === 'lighthouse') {
      addFormaModel(root, 'lighthouse')
    } else if (landmark.kind === 'fort') {
      addFormaModel(root, 'fort')
    } else if (landmark.kind === 'jetty') {
      addFormaModel(root, 'jetty', {
        scale: new Vector3(landmark.size.x / 4.2, 1, landmark.size.z / 30),
      })
    } else if (landmark.kind === 'wreck-beached') {
      addFormaModel(root, 'wreck', {
        position: new Vector3(0, -0.9, 0),
        rotation: new Vector3(0.12, 0, 0.62),
        ink: true,
      })
    }
  }

  const hulkRoot = new Group()
  hulkRoot.position.set(scenario.hulk.pos.x, scenario.hulk.pos.y, scenario.hulk.pos.z)
  hulkRoot.rotation.set(0, scenario.hulk.yaw, 0.17)
  scene.add(hulkRoot)
  addFormaModel(hulkRoot, 'hulk', {
    position: new Vector3(0, -0.35, 0),
    ink: true,
  })

  // --- Buoys: one InstancedMesh per (kind prefix, material) bucket -----------------------

  const buoyEntries: Array<BuoyEntry[]> = Array.from({ length: scenario.buoys.length }, () => [])
  const buoyMeshes: InstancedMesh[] = []
  const prefixSpecs = new Map<string, number[]>()
  const prefixFor = (kind: string): string => {
    if (kind === 'gate') return 'buoy_gate_'
    if (kind.startsWith('channel')) return 'buoy_channel_'
    return 'buoy_slalom_'
  }
  for (let i = 0; i < scenario.buoys.length; i++) {
    const spec = scenario.buoys[i]
    if (spec === undefined) continue
    const prefix = prefixFor(spec.kind)
    const bucket = prefixSpecs.get(prefix)
    if (bucket === undefined) prefixSpecs.set(prefix, [i])
    else bucket.push(i)
  }
  for (const [prefix, indices] of prefixSpecs) {
    const groups = getMergedGroups('fittings', prefix)
    for (const [materialName, geometry] of groups) {
      const material =
        materialName === 'paint'
          ? trackMaterial(
              createCelMaterial({
                albedo: '#ffffff',
                vertexColors: true,
                bandFloor: 0.08,
                bandStep: 0.3,
                specular: 0.04,
                shininess: 20,
              }).material,
            )
          : formaMaterial(materialName)
      const mesh = new InstancedMesh(geometry, material, indices.length)
      mesh.name = `Buoys_${prefix}${materialName}`
      mesh.castShadow = false
      mesh.receiveShadow = true
      mesh.frustumCulled = false
      for (let slot = 0; slot < indices.length; slot++) {
        const buoyIndex = indices[slot]
        if (buoyIndex === undefined) continue
        const spec = scenario.buoys[buoyIndex]
        if (spec !== undefined && materialName === 'paint') {
          mesh.setColorAt(slot, linearFromSrgb(spec.color.r, spec.color.g, spec.color.b))
        }
        buoyEntries[buoyIndex]?.push({ mesh, slot })
      }
      if (mesh.instanceColor !== null) mesh.instanceColor.needsUpdate = true
      mesh.instanceMatrix.setUsage(DynamicDrawUsage)
      scope.track(mesh)
      buoyMeshes.push(mesh)
      scene.add(mesh)
    }
  }

  const buoyMatrix = new Matrix4()
  const buoyPos = new Vector3()
  const buoyQuat = new Quaternion()
  for (let i = 0; i < scenario.buoys.length; i++) {
    const entries = buoyEntries[i]
    if (entries === undefined) continue
    const pose = world.getBuoyRenderPose(i, 1)
    composePose(pose, buoyMatrix, buoyPos, buoyQuat)
    for (const entry of entries) entry.mesh.setMatrixAt(entry.slot, buoyMatrix)
  }
  for (const mesh of buoyMeshes) mesh.instanceMatrix.needsUpdate = true

  // --- Player ship ----------------------------------------------------------------------

  const shipRoot = new Group()
  shipRoot.name = 'ShipRoot'
  scene.add(shipRoot)

  const hullGroup = new Group()
  hullGroup.matrixAutoUpdate = false
  hullGroup.matrix.copy(hullMatrix(config))
  hullGroup.matrixWorldNeedsUpdate = true
  shipRoot.add(hullGroup)

  const transform = hullTransform(config)
  const localWaterline = -transform.oy / Math.max(transform.sy, 0.001)
  const localWaterlineWidth = Math.max(0.16, draft * 0.12) / Math.max(transform.sy, 0.001)
  const palette = PRESET_HULL_PALETTE[selectedPreset] ?? {}
  const shipGroups = getMergedGroups(selectedPreset)
  for (const [materialName, geometry] of shipGroups) {
    const material = formaMaterial(materialName, {
      applyPlanks: PLANKED_MATERIALS.has(materialName),
      shipLength: length,
      colorOverride: palette[materialName],
      waterlineY: materialName === 'hull' ? localWaterline : -1000,
      waterlineWidth: materialName === 'hull' ? localWaterlineWidth : 0,
    })
    const mesh = new Mesh(geometry, material)
    mesh.castShadow = SHIP_SHADOW_CASTERS.has(materialName)
    mesh.receiveShadow = true
    hullGroup.add(mesh)
    if (materialName === 'hull') {
      attachHullInk(mesh, geometry)
    }
  }

  // Wheel, fixed helm stand and hinged rudder (exact `view.gd` placement).
  const wheelRadius = clamp(beam * 0.17, 0.34, 0.72)
  const wheelPivotNode = new Group()
  wheelPivotNode.position.copy(wheelPivot(config))
  wheelPivotNode.rotation.x = Math.PI * 0.5
  shipRoot.add(wheelPivotNode)

  const wheelSpin = new Group()
  const wheelScale = (wheelRadius / 0.5) * 0.82
  wheelSpin.scale.setScalar(wheelScale)
  wheelPivotNode.add(wheelSpin)
  for (const [materialName, geometry] of getMergedGroups('fittings', 'wheel_')) {
    const mesh = new Mesh(geometry, formaMaterial(materialName))
    mesh.castShadow = false
    wheelSpin.add(mesh)
  }

  const helmStand = new Group()
  const hubReach = wheelRadius * 0.95
  helmStand.scale.set(wheelScale, wheelScale, hubReach / 0.95)
  wheelPivotNode.add(helmStand)
  for (const [materialName, geometry] of getMergedGroups('fittings', 'helmstand_')) {
    const mesh = new Mesh(geometry, formaMaterial(materialName))
    mesh.castShadow = false
    helmStand.add(mesh)
  }

  const rudderTransformSpec = rudderTransform(config)
  const rudderNode = new Group()
  rudderNode.position.copy(rudderTransformSpec.position)
  shipRoot.add(rudderNode)
  for (const [materialName, geometry] of getMergedGroups('fittings', 'rudder_')) {
    const mesh = new Mesh(geometry, formaMaterial(materialName))
    mesh.scale.copy(rudderTransformSpec.scale)
    mesh.castShadow = false
    rudderNode.add(mesh)
  }

  const gudgeon = new Group()
  gudgeon.position.copy(rudderTransformSpec.position)
  shipRoot.add(gudgeon)
  for (const [materialName, geometry] of getMergedGroups('fittings', 'rudder_gudgeon_')) {
    const mesh = new Mesh(geometry, formaMaterial(materialName))
    mesh.castShadow = false
    gudgeon.add(mesh)
  }

  // Sweep oars and their baked oar-port rings.
  const sweepOars = createSweepOars(scope)
  shipRoot.add(sweepOars.group)
  sweepOars.build(config, deck, hullVerts, getMergedFitting(OAR_OARPORT_PREFIX))
  const oarInstanceMeshes: InstancedMesh[] = []
  sweepOars.group.traverse((node) => {
    const instanced = node as InstancedMesh
    if ((instanced as { isInstancedMesh?: boolean }).isInstancedMesh === true) {
      oarInstanceMeshes.push(instanced)
    }
  })

  // --- Masts, yards, square sails, rigging and headsails --------------------------------

  const masts = mastLayout(config.mast_count, length)
  const foreMast = masts[0] ?? { z: 0, height: length * 0.95 }
  const mainIndex = masts.length >= 2 ? 1 : 0
  const fat = mastFat(config)
  const qd = quarterdeck(config)
  const rigSegments: RigSegment[] = []
  const yardPivots: Group[] = []
  const addFitting = (
    prefix: string,
    position: Vector3,
    scale: Vector3,
    castsShadow: boolean,
  ): void => {
    for (const [materialName, geometry] of getMergedGroups('fittings', prefix)) {
      const mesh = new Mesh(geometry, formaMaterial(materialName))
      mesh.position.copy(position)
      mesh.scale.copy(scale)
      mesh.castShadow = castsShadow
      mesh.receiveShadow = true
      shipRoot.add(mesh)
    }
  }

  const sailGeometry = scope.track(buildSquareSailGeometry(10, 8))
  const sailMaterial = createSailMaterial({
    sailColor: SAIL_CANVAS,
    stripeColor: accent(selectedPreset),
    bandACenter: bandA(selectedPreset).center,
    bandAWidth: bandA(selectedPreset).width,
    bandBCenter: bandB(selectedPreset).center,
    bandBWidth: bandB(selectedPreset).width,
    belly: 0.58,
    luffPin: 0,
    clothMode: 1,
    flutterAmp: 0.14,
  })
  trackMaterial(sailMaterial.material)

  const yardGeometry = getMergedFitting('yard_')
  const bowSprit = bowspritTip(config)
  const foreZ = foreMast.z
  const foreH = foreMast.height

  for (let m = 0; m < masts.length; m++) {
    const station = masts[m]
    if (station === undefined) continue
    const mz = station.z
    const mastH = station.height
    const onRaisedDeck = Math.abs(mz - qd.z) <= qd.length * 0.5
    const stepBase = onRaisedDeck ? deck + qd.height : deck

    addFitting('mast_spar', new Vector3(0, deck, mz), new Vector3(fat, mastH, fat), true)
    addFitting('mast_step', new Vector3(0, stepBase, mz), new Vector3(fat, 1, fat), false)
    if (onRaisedDeck) {
      addFitting('mast_partners', new Vector3(0, stepBase, mz), new Vector3(fat, 1, fat), false)
    }
    addFitting(
      'mast_collar',
      new Vector3(0, deck + mastH * 0.56, mz),
      new Vector3(fat, 1, fat),
      false,
    )
    addFitting('mast_top', new Vector3(0, deck + mastH * 0.7, mz), new Vector3(fat, 1, fat), false)
    addFitting(
      'mast_crosstree',
      new Vector3(0, deck + mastH * 0.715, mz),
      new Vector3(fat, 1, fat),
      false,
    )
    addFitting(
      'mast_cap',
      new Vector3(0, deck + mastH * 0.995, mz),
      new Vector3(fat, 1, fat),
      false,
    )

    for (let tier = 0; tier < 2; tier++) {
      const heightRatio = tier === 0 ? 0.54 : 0.82
      const yardY = deck + mastH * heightRatio
      let sailWidth = length * (tier === 0 ? 0.4 : 0.27)
      if (m === 2) sailWidth *= 0.82
      const sailHeight = mastH * (tier === 0 ? 0.27 : 0.18)

      const pivot = new Group()
      pivot.position.set(0, yardY, mz - 0.16)
      shipRoot.add(pivot)
      yardPivots.push(pivot)

      if (yardGeometry !== null) {
        const yard = new Mesh(yardGeometry, formaMaterial('mast_wood'))
        yard.scale.set((sailWidth * 1.16) / 1.06, 1, 1)
        yard.castShadow = true
        yard.receiveShadow = true
        pivot.add(yard)
      }

      const sail = new Mesh(sailGeometry, sailMaterial.material)
      sail.scale.set(sailWidth, sailHeight, 1)
      sail.position.set(0, -0.05, 0)
      sail.castShadow = true
      sail.receiveShadow = true
      pivot.add(sail)
    }

    for (const side of [-1, 1]) {
      for (const dz of [-0.06, 0.06]) {
        const landZ = mz + length * dz
        let landX = hullSideAt(hullVerts, config, landZ, deck + 0.05) + 0.06
        if (landX <= 0.06) {
          landX = sweepHalfWidth(selectedPreset, landZ, length, beam) + 0.06
        }
        rigSegments.push({
          a: new Vector3(0, deck + mastH * 0.9, mz),
          b: new Vector3(side * landX, deck + 0.1, landZ),
          radius: 0.025,
        })
      }
    }
    rigSegments.push({
      a: new Vector3(0, deck + mastH * 0.95, mz),
      b: bowSprit.clone(),
      radius: 0.022,
    })
  }

  // Headsails: luff pinned to the real forestay / inner stay, clew eased to leeward.
  const headsailInitialWind = new Vector3()
  const scenarioWindRad = (scenario.windToDeg * Math.PI) / 180
  headsailInitialWind.set(Math.sin(scenarioWindRad), 0, -Math.cos(scenarioWindRad))
  let headsailSide = headsailSideForWind(headsailInitialWind, scenario.spawnYaw, 1)

  const headsailCount = Math.max(1, headsails(selectedPreset))
  const headsailGeometry = scope.track(buildHeadsailGeometry(6, 8))
  const headsailNodes: Group[] = []
  const headsailMaterials: SailMaterial[] = []
  const headsailSides: number[] = []

  const buildHeadsailSpecs = (side: number): HeadsailSpec[] =>
    buildHeadsails({
      count: headsailCount,
      length,
      beam,
      deckY: deck,
      foreZ,
      foreH,
      bowspritTip: bowSprit,
      windTo: headsailInitialWind,
      preset: selectedPreset,
      sideOverride: side,
    })

  const initialHeadsails = buildHeadsailSpecs(headsailSide)
  for (let h = 0; h < initialHeadsails.length; h++) {
    const spec = initialHeadsails[h]
    if (spec === undefined) continue
    const material = createSailMaterial({
      sailColor: SAIL_CANVAS,
      stripeColor: SAIL_CANVAS,
      bandAWidth: 0,
      bandBWidth: 0,
      belly: spec.belly,
      luffPin: 1,
      clothMode: 1,
      flutterAmp: 0.05,
    })
    trackMaterial(material.material)
    const node = new Group()
    node.name = `Headsail_${h}`
    node.matrixAutoUpdate = false
    shipRoot.add(node)
    const cloth = new Mesh(headsailGeometry, material.material)
    cloth.castShadow = true
    cloth.receiveShadow = true
    node.add(cloth)
    headsailNodes.push(node)
    headsailMaterials.push(material)
    headsailSides.push(headsailSide)
    if (spec.kind === 'inner') {
      rigSegments.push({ a: spec.stayTop, b: spec.stayBottom, radius: 0.012 })
    }
  }

  const applyHeadsailSpecs = (specs: readonly HeadsailSpec[]): void => {
    for (let h = 0; h < specs.length; h++) {
      const spec = specs[h]
      const node = headsailNodes[h]
      if (spec === undefined || node === undefined) continue
      node.matrix.copy(spec.basis.matrix)
      node.matrixWorldNeedsUpdate = true
    }
  }
  applyHeadsailSpecs(initialHeadsails)

  // One merged rigging mesh: five-sided cylinders, shadows off (sub-pixel lines).
  const riggingGeometry = buildRiggingGeometry(rigSegments)
  if (riggingGeometry !== null) {
    scope.track(riggingGeometry)
    const rigging = new Mesh(riggingGeometry, formaMaterial('port_dark'))
    rigging.castShadow = false
    rigging.receiveShadow = true
    shipRoot.add(rigging)
  }

  // Masthead pennants share one accent material and the same apparent-wind halo.
  const pennantLength = Math.max(1.2, length * 0.16)
  const pennantGeometry = scope.track(
    buildPennantGeometry(pennantLength, Math.max(0.24, length * 0.032)),
  )
  const pennantMaterial = createPennantMaterial({
    color: accent(selectedPreset),
    glow: emission(selectedPreset),
    flagLength: pennantLength,
  })
  trackMaterial(pennantMaterial.material)
  const pennants: Group[] = []
  for (let m = 0; m < masts.length; m++) {
    const station = masts[m]
    if (station === undefined) continue
    const node = new Group()
    node.name = m === mainIndex ? 'WindPennant' : `WindPennant_${m}`
    node.position.set(0, deck + station.height + 0.45, station.z)
    shipRoot.add(node)
    const flag = new Mesh(pennantGeometry, pennantMaterial.material)
    flag.castShadow = false
    flag.receiveShadow = true
    node.add(flag)
    pennants.push(node)
  }

  // --- Wake & spray ---------------------------------------------------------------------

  const wakeMaterial = createWakeMaterial()
  trackMaterial(wakeMaterial.material)
  wakeMaterial.uniforms.uBeam.value = beam
  wakeMaterial.uniforms.uShipLength.value = length
  const wakeFx = createWakeFx(wakeMaterial.material, config)
  scene.add(wakeFx.root)
  scope.track(wakeFx)
  const bowAnchor = bowSprayAnchor(config, hullVerts)

  // --- Debug gizmos ---------------------------------------------------------------------

  const gizmos = createHelmDebugGizmos(scene, scope)
  let gizmosVisible = false

  // --- Camera ---------------------------------------------------------------------------

  const rig = new HelmCameraRig(Math.max(1, window.innerWidth) / Math.max(1, window.innerHeight))
  const camera = rig.camera

  // --- Per-frame scratch (zero allocation) ----------------------------------------------

  const hullPosition = new Vector3()
  const hullQuaternion = new Quaternion()
  const inverseHullQuaternion = new Quaternion()
  const hullWorldMatrix = new Matrix4()
  const wakeHullMatrix = new Matrix4()
  const windWorld = new Vector3()
  const windLocal = new Vector3()
  const sunTargetPosition = new Vector3()

  let yardVisual = 0
  let backedVisual = 0
  let lastWorld = world

  const updateSailUniforms = (telemetry: Telemetry): void => {
    const billow = telemetry.sailBillow
    const luff = telemetry.sailLuff
    const reef = clamp(telemetry.sailHoist, 0.08, 1)
    const efficiency = telemetry.sailEfficiency
    sailMaterial.uniforms.uBillow.value = billow
    sailMaterial.uniforms.uLuff.value = luff
    sailMaterial.uniforms.uReef.value = reef
    sailMaterial.uniforms.uEfficiency.value = efficiency
    for (const material of headsailMaterials) {
      material.uniforms.uBillow.value = billow
      material.uniforms.uLuff.value = luff
      material.uniforms.uReef.value = reef
      material.uniforms.uEfficiency.value = efficiency
    }
  }

  const updateHeadsailTack = (tickWorld: HelmWorld, dt: number): void => {
    if (headsailNodes.length === 0) return
    const telemetry = tickWorld.getTelemetry()
    windWorld.set(
      telemetry.apparentWindTo.x,
      telemetry.apparentWindTo.y,
      telemetry.apparentWindTo.z,
    )
    if (Math.hypot(windWorld.x, windWorld.z) < 0.05) {
      windWorld.set(telemetry.trueWindTo.x, telemetry.trueWindTo.y, telemetry.trueWindTo.z)
    }
    if (Math.hypot(windWorld.x, windWorld.z) < 0.001) return

    const pose = tickWorld.getHullRenderPose(1)
    const yaw = 2 * Math.atan2(pose.quat.y, pose.quat.w)
    const target = headsailSideForWind(windWorld, yaw, headsailSide)
    let changed = false

    const step = Math.max(dt, 0) / HEADSHEET_SWEEP_SECONDS
    let next = moveToward(headsailSides[0] ?? headsailSide, target, step)
    if (Math.abs(next) < 0.06 && Math.abs(target) > 0.5) next = Math.sign(target) * 0.06
    if (Math.abs(next - (headsailSides[0] ?? headsailSide)) > 0.00001) {
      headsailSides[0] = next
      headsailSide = next
      changed = true
    }
    for (let h = 1; h < headsailSides.length; h++) {
      if (
        Math.sign(headsailSides[0] ?? headsailSide) === Math.sign(target) &&
        Math.abs(headsailSides[0] ?? headsailSide) > 0.4
      ) {
        let inner = moveToward(headsailSides[h] ?? headsailSide, target, step)
        if (Math.abs(inner) < 0.06 && Math.abs(target) > 0.5) inner = Math.sign(target) * 0.06
        if (Math.abs(inner - (headsailSides[h] ?? headsailSide)) > 0.00001) {
          headsailSides[h] = inner
          changed = true
        }
      }
    }
    if (!changed) return
    applyHeadsailSpecs(buildHeadsailSpecs(headsailSide))
  }

  const updateCamera = (frameDt: number, orbitActive: boolean, paused: boolean): boolean => {
    if (orbitActive || paused) return false
    const telemetry = lastWorld.getTelemetry()
    rig.update(hullWorldMatrix, length, draft, telemetry.speedMs, telemetry.heelDeg, frameDt)
    return true
  }

  const updateSky = (): void => {
    sky.position.set(camera.position.x, 0, camera.position.z)
  }

  const updateSun = (): void => {
    sunTargetPosition.set(
      Math.round(hullPosition.x / SHADOW_SNAP) * SHADOW_SNAP,
      Math.round(hullPosition.y / SHADOW_SNAP) * SHADOW_SNAP,
      Math.round(hullPosition.z / SHADOW_SNAP) * SHADOW_SNAP,
    )
    sun.target.position.copy(sunTargetPosition)
    sun.position.copy(sunTargetPosition).add(SUN_OFFSET)
    sun.target.updateMatrixWorld()
  }

  const updateBuoys = (tickWorld: HelmWorld, alpha: number): void => {
    for (let i = 0; i < buoyEntries.length; i++) {
      const entries = buoyEntries[i]
      if (entries === undefined) continue
      const pose = tickWorld.getBuoyRenderPose(i, alpha)
      composePose(pose, buoyMatrix, buoyPos, buoyQuat)
      for (const entry of entries) entry.mesh.setMatrixAt(entry.slot, buoyMatrix)
    }
    for (const mesh of buoyMeshes) mesh.instanceMatrix.needsUpdate = true
  }

  const updateShipPresentation = (tickWorld: HelmWorld, frameDt: number): void => {
    const telemetry = tickWorld.getTelemetry()
    const dt = clamp(frameDt, 1 / 240, 0.1)
    yardVisual += (telemetry.yardAngleRad - yardVisual) * (1 - Math.exp(-14 * dt))
    for (const pivot of yardPivots) pivot.rotation.y = -yardVisual
    wheelSpin.rotation.y = telemetry.rudderAngleRad * 4
    rudderNode.rotation.y = -telemetry.rudderAngleRad

    updateSailUniforms(telemetry)

    const windRatio = clamp(telemetry.apparentWindSpeedKnots / 18, 0, 1)
    const heelRatio = clamp(Math.abs(telemetry.heelDeg) / 25, 0, 1)
    pennantMaterial.uniforms.uSway.value =
      pennantLength * (0.03 + 0.1 * windRatio + 0.03 * heelRatio)

    windWorld.set(
      telemetry.apparentWindTo.x,
      telemetry.apparentWindTo.y,
      telemetry.apparentWindTo.z,
    )
    if (windWorld.lengthSq() < 1e-4) {
      windWorld.set(telemetry.trueWindTo.x, telemetry.trueWindTo.y, telemetry.trueWindTo.z)
    }
    windWorld.y = 0
    if (windWorld.lengthSq() > 1e-6) {
      windWorld.normalize()
      inverseHullQuaternion.copy(hullQuaternion).invert()
      windLocal.copy(windWorld).applyQuaternion(inverseHullQuaternion)
      for (const pennant of pennants) {
        pennant.quaternion.setFromUnitVectors(BACKWARD, windLocal)
      }
    }
  }

  return {
    scene,
    camera,

    sync(tickWorld, alpha, frameDt, orbitActive, paused) {
      lastWorld = tickWorld
      const pose = tickWorld.getHullRenderPose(alpha)
      hullPosition.set(pose.pos.x, pose.pos.y, pose.pos.z)
      hullQuaternion.set(pose.quat.x, pose.quat.y, pose.quat.z, pose.quat.w)
      hullWorldMatrix.compose(hullPosition, hullQuaternion, ONE)
      shipRoot.position.copy(hullPosition)
      shipRoot.quaternion.copy(hullQuaternion)

      const origin = snapOceanOrigin(hullPosition.x, hullPosition.z)
      if (origin.x !== lastGridX || origin.z !== lastGridZ) {
        lastGridX = origin.x
        lastGridZ = origin.z
        ocean.position.set(origin.x, 0, origin.z)
        oceanMat.uniforms.uGridOrigin.value.set(origin.x, origin.z)
        oceanMat.applyCoastalSpecs(scenario.islands, scenario.shoals, {
          x: origin.x,
          z: origin.z,
        })
      }

      const nextSeaState = effectiveSeaState(scenario.seaState, config.sea_state_override)
      if (nextSeaState !== lastSeaState) {
        lastSeaState = nextSeaState
        oceanMat.applyWavePayload(buildWaveShaderPayload(nextSeaState))
        oceanMat.uniforms.uFoamGate.value = clamp((nextSeaState - 0.35) / 1.4, 0.15, 1.4)
      }

      updateBuoys(tickWorld, alpha)
      updateShipPresentation(tickWorld, frameDt)

      if (gizmosVisible) {
        gizmos.update(hullWorldMatrix, config, tickWorld.sim.probes, tickWorld.getTelemetry())
      }

      updateCamera(frameDt, orbitActive, paused)
      updateSun()
      updateSky()
    },

    advanceEffects(tickWorld, dt) {
      lastWorld = tickWorld
      const simTime = wrapTime(tickWorld.sim.elapsed)
      oceanMat.uniforms.uTime.value = simTime
      sailMaterial.uniforms.uTime.value = simTime
      for (const material of headsailMaterials) material.uniforms.uTime.value = simTime
      pennantMaterial.uniforms.uTime.value = simTime

      const telemetry = tickWorld.getTelemetry()
      const mismatch = Math.abs(radToDeg(telemetry.yardAngleRad - telemetry.optimalYardAngleRad))
      const target = smoothstep(40, 70, mismatch)
      backedVisual += (target - backedVisual) * (1 - Math.exp(-6 * Math.max(dt, 0)))

      updateHeadsailTack(tickWorld, dt)
      for (let h = 0; h < headsailMaterials.length; h++) {
        const material = headsailMaterials[h]
        if (material === undefined) continue
        const side = Math.abs(headsailSides[h] ?? headsailSide)
        material.uniforms.uCamber.value = side * (1 - backedVisual)
      }

      const pose = tickWorld.getHullRenderPose(1)
      composePose(pose, wakeHullMatrix, hullPosition, hullQuaternion)
      wakeFx.advanceTick(
        dt,
        wakeHullMatrix,
        telemetry,
        config,
        tickWorld.sim.waveParams,
        tickWorld.sim.elapsed,
        bowAnchor,
      )
      wakeMaterial.uniforms.uArcNow.value = wakeFx.arcNow

      sweepOars.advance(telemetry, config, dt)
    },

    setPlankShading(enabled) {
      plankShadingEnabled = enabled
      for (const handle of plankHandles) handle.setPlankStrength(enabled ? 1 : 0)
    },

    setGizmosVisible(visible) {
      gizmosVisible = visible
      gizmos.setVisible(visible)
    },

    getGizmosVisible: () => gizmosVisible,

    setCameraPreset(next) {
      rig.setPreset(next)
    },

    getCameraPreset: () => rig.getPreset(),

    snapCamera(tickWorld) {
      lastWorld = tickWorld
      const pose = tickWorld.getHullRenderPose(1)
      hullPosition.set(pose.pos.x, pose.pos.y, pose.pos.z)
      hullQuaternion.set(pose.quat.x, pose.quat.y, pose.quat.z, pose.quat.w)
      hullWorldMatrix.compose(hullPosition, hullQuaternion, ONE)
      rig.snap()
      const telemetry = tickWorld.getTelemetry()
      rig.update(hullWorldMatrix, length, draft, telemetry.speedMs, telemetry.heelDeg, 1 / 60)
      updateSun()
      updateSky()
    },

    orbitCamera(deltaX, deltaY) {
      rig.addOrbitDrag(deltaX, deltaY)
    },

    resize(width, height, nextPixelRatio) {
      rig.resize(width, height)
      if (nextPixelRatio !== undefined && Number.isFinite(nextPixelRatio) && nextPixelRatio > 0) {
        pixelRatio = clampPixelRatio(nextPixelRatio)
        for (const ink of inkHandles) ink.uniforms.outlinePx.value = 2 * pixelRatio
      }
    },

    dispose() {
      scene.clear()
      for (const mesh of oarInstanceMeshes) mesh.dispose()
      sweepOars.dispose()
      scope.dispose()
    },
  }
}

/** Build one merged five-sided cylinder shell for every static shroud, stay and inner stay. */
function buildRiggingGeometry(segments: readonly RigSegment[]): BufferGeometry | null {
  const pieces: BufferGeometry[] = []
  const direction = new Vector3()
  const midpoint = new Vector3()
  const quaternion = new Quaternion()
  const matrix = new Matrix4()
  for (const segment of segments) {
    direction.subVectors(segment.b, segment.a)
    const segmentLength = direction.length()
    if (segmentLength < 0.01) continue
    const geometry = new CylinderGeometry(
      segment.radius,
      segment.radius,
      segmentLength,
      5,
      1,
      false,
    )
    direction.multiplyScalar(1 / segmentLength)
    midpoint.copy(segment.a).add(segment.b).multiplyScalar(0.5)
    quaternion.setFromUnitVectors(UP, direction)
    matrix.compose(midpoint, quaternion, ONE)
    geometry.applyMatrix4(matrix)
    pieces.push(geometry)
  }
  if (pieces.length === 0) return null
  const merged = mergeGeometries(pieces, false)
  for (const geometry of pieces) geometry.dispose()
  return merged
}
