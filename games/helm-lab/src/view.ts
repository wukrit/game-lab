// Helm Lab Three.js r187 WebGPU/TSL view: the scene, lighting, ocean, archipelago, Baku ships,
// sails, pennants, wake, oars, debug gizmos and camera rig.
//
// Ownership contract (see assets/model-assets.ts, world/island-builder.ts and
// world/ocean-surface.ts): geometries returned by the shared caches are permanent and are NEVER
// disposed by a view. Only this view's own geometries (sky dome, sail cloths, rigging) and all of
// this view's materials live in its ResourceScope, plus the wake/oars/light handles that own GPU
// buffers of their own. That is what keeps the 3x reset leak check flat.
//
// The scene fog is a `FogExp2`: Three only builds a scene fog node when `scene.fog` is set, which
// is what makes r187 call `setupFog()` on every custom node material. Each custom material
// overrides that hook with the shared exponential fog and its near-camera fade.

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
  LOD,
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
  buildHeadsailGeometry,
  buildHeadsails,
  buildPennantGeometry,
  buildSquareSailGeometry,
  type HeadsailSpec,
  headsailSideForWind,
} from './assets/headsail-layout.ts'
import {
  getHullVertices,
  getMergedFitting,
  getMergedGroups,
  type ModelKey,
} from './assets/model-assets.ts'
import { accent, bandA, bandB, emission, headsails, SAIL_CANVAS } from './assets/sail-palette.ts'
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
} from './assets/ship-layout.ts'
import { createWeatherMaps } from './assets/weather-maps.ts'
import { CAMERA_PRESETS, type CameraPreset, HelmCameraRig } from './camera.ts'
import { createHelmDebugGizmos } from './debug-gizmos.ts'
import { createAtmosphere } from './shaders/atmosphere.ts'
import { type CelMaterialHandle, createCelMaterial, type PlankMode } from './shaders/cel-surface.ts'
import {
  createSurfaceFog,
  FOG_COLOR_HEX,
  FOG_DENSITY,
  GROUND_AMBIENT_HEX,
  SKY_COLOR_HEX,
  SUN_COLOR_HEX,
  SUN_DIR,
  SUN_ENERGY,
} from './shaders/fog.ts'
import { createHullInkMaterial, type HullInkHandle } from './shaders/hull-ink.ts'
import { createOceanMaterial } from './shaders/ocean.ts'
import { createPennantMaterial } from './shaders/pennant.ts'
import { createSailMaterial, type SailMaterial } from './shaders/sail.ts'
import { createSkyMaterial } from './shaders/sky.ts'
import { createStarChart } from './shaders/stars.ts'
import { createWakeMaterial } from './shaders/wake.ts'
import { harborLayout, QUAY_HEIGHT } from './sim/harbor.ts'
import { normalizedDistance } from './sim/island-shape.ts'
import { clamp, moveToward, radToDeg, smoothstep } from './sim/math.ts'
import type { BroadsideSide, ShipPresetId, Telemetry } from './sim/types.ts'
import type { Voyage } from './sim/voyage.ts'
import { buildWaveShaderPayload, effectiveSeaState, wrapTime } from './sim/waves.ts'
import type { HelmWorld } from './sim/world.ts'
import { type CannonFxAimPreview, createCannonFx } from './world/cannon-fx.ts'
import { IslandBuilder, landmarkPadRadius } from './world/island-builder.ts'
import { getOceanGeometry, snapOceanOrigin } from './world/ocean-surface.ts'
import { createSeaMarks } from './world/sea-marks.ts'
import { createSweepOars } from './world/sweep-oars.ts'
import { createTargetMeshes, type TargetVisualState } from './world/target-meshes.ts'
import { createWakeFx } from './world/wake-fx.ts'
import { createWeatherFx } from './world/weather-fx.ts'
import { createWildlife } from './world/wildlife.ts'

export { CAMERA_PRESETS, type CameraPreset, type CannonFxAimPreview }

export interface HelmViewOptions {
  gift: { readonly flying: boolean }
  voyage: Voyage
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
  getOrbitYaw(): number
  setBroadsideSide(side: BroadsideSide): void
  setAimFocus(aiming: boolean, side: BroadsideSide): void
  addCameraShake(amount: number): void
  setAimPreview(preview: CannonFxAimPreview | null): void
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

const MODEL_ALBEDO: Record<string, string> = {
  hull: '#9a6a37',
  timber: '#854629',
  deck_light: '#dfad70',
  deck_dark: '#c08456',
  trim: '#512e25',
  brass: '#f3b444',
  mast_wood: '#854629',
  port_dark: '#1a191d',
  iron: '#3f4247',
  glass: '#a8d8e8',
  window: '#339baa',
  lamp: '#ffb444',
  rope: '#b09a73',
  stone: '#c3a486',
  white: '#f2f6f8',
  red: '#d23a4a',
  green: '#2f8f5b',
  leaf: '#2f6a2f',
  frond: '#3d8535',
  trunk: '#7f5b38',
  rock: '#7a766b',
  driftwood: '#8a7a66',
  tuft: '#9a9a4a',
  roof: '#ac3b2b',
  flag: '#a62135',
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
  sloop: { hull: '#99402c', hull_dark: '#202439', hull_light: '#ffdd91' },
  brigantine: { hull: '#6c3a26', hull_dark: '#093041', hull_light: '#f5bb59' },
  galleon: { hull: '#493032', hull_dark: '#18182c', hull_light: '#e19d3a' },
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
      seamDarkness: 0.36,
      bevelStrength: 0.22,
      toneVariation: 0.105,
    }
  }
  if (materialName === 'deck_light' || materialName === 'deck_dark') {
    return {
      mode: 2,
      strength: 1,
      width: 0.2715,
      length: 2.2,
      sheerCurve: 0,
      seamDarkness: 0.31,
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
    toneVariation: 0.105,
  }
}

interface ModelMaterialOptions {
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
 * `dispose()` it before dropping the world. All shared Baku / island / ocean geometries stay
 * alive across resets by design.
 */
export function createHelmView(world: HelmWorld, options: HelmViewOptions): HelmView {
  const scope = new ResourceScope()
  const scene = new Scene()
  const air = createAtmosphere(scope, world.sim.weather)
  const weatherFx = createWeatherFx(scene, scope, air, world.sim.weather)
  const wildlife = createWildlife(scene, scope, world, air)
  const updateMarks = createSeaMarks(scene, scope, world, air, options.voyage)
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

  const modelMaterial = (materialName: string, opts: ModelMaterialOptions = {}): Material => {
    if (materialName === 'lamp') {
      const key = 'lamp'
      const cached = materialCache.get(key)
      if (cached !== undefined) return cached
      const lamp = new MeshBasicNodeMaterial({ color: '#ffb444' })
      lamp.color.multiplyScalar(1.35)
      trackMaterial(lamp)
      materialCache.set(key, lamp)
      return lamp
    }

    const baseColor =
      opts.colorOverride ??
      (materialName === 'accent' ? accent(selectedPreset) : MODEL_ALBEDO[materialName]) ??
      '#b8b8b8'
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
    let bandFloor = 0.12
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
      bandFloor = 0.22
      specular = 0.06
      shininess = 22
    } else if (materialName === 'stone') {
      bandFloor = 0.06
    }

    const handle = createCelMaterial({
      air,
      litWindows: materialName === 'window',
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
      masonry: materialName === 'stone',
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

  // The weather sample is ready before the first paused frame.
  const initialSeaState = effectiveSeaState(scenario.seaState, config.sea_state_override)
  const initialStorm = world.sim.weather.local.cloud
  const maps = createWeatherMaps(scope)
  const skyGeometry = scope.track(new SphereGeometry(900, 24, 16))
  // The handle owns the material (the shared cloud atlas is module-cached and never disposed).
  const sky = scope.track(
    createSkyMaterial(maps.bank, air, createStarChart(scope), {
      storm: initialStorm,
      windToDeg: scenario.windToDeg,
    }),
  )
  const skyMesh = new Mesh(skyGeometry, sky.material)
  skyMesh.frustumCulled = false
  skyMesh.renderOrder = -10
  scene.add(skyMesh)
  // Frame 0 cloud offset: same clock the sim will publish once it starts stepping.
  sky.setClock(world.sim.elapsed, scenario.windToDeg, initialStorm)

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

  const hemisphere = new HemisphereLight(SKY_COLOR_HEX, GROUND_AMBIENT_HEX, 0.47)
  scene.add(hemisphere)
  scope.trackObject(hemisphere)

  // --- Ocean ----------------------------------------------------------------------------

  const seaState = initialSeaState
  const oceanMat = createOceanMaterial(maps.sea, air, maps.bank, sky.uniforms)
  // Keep the far-sea sun glitter on the exact same solar vector as the sky's disc.
  oceanMat.uniforms.uSunDir.value.set(SUN_DIR[0], SUN_DIR[1], SUN_DIR[2])
  oceanMat.applyWavePayload(buildWaveShaderPayload(seaState))
  trackMaterial(oceanMat.material)
  oceanMat.uniforms.uHullSize.value.set(beam * 0.5, length * 0.5)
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
    if (landmark.kind === 'jetty') {
      const harbor = harborLayout(landmark)
      builders.find((b) => b.island.id === harbor.islandId)?.reserveQuay(harbor)
      continue
    }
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
      air,
      albedo: '#ffffff',
      vertexColors: true,
      bandFloor: 0.06,
      bandStep: 0.3,
    }).material,
  )
  for (let index = 0; index < builders.length; index++) {
    const builder = builders[index]
    if (builder === undefined) continue
    const { close, distant } = builder.buildLevels()
    const island = new LOD()
    island.position.set(builder.island.pos.x, 0, builder.island.pos.z)
    const distance = builder.island.radius + 155
    for (const geometry of [close, distant]) {
      const mesh = new Mesh(geometry, terrainMaterial)
      mesh.castShadow = true
      mesh.receiveShadow = true
      island.addLevel(mesh, geometry === close ? 0 : distance, 0.12)
    }
    scene.add(island)
  }

  const attachHullInk = (parent: Mesh, geometry: BufferGeometry): void => {
    geometry.computeBoundingBox()
    const box = geometry.boundingBox
    const centreY = box === null ? 0 : (box.min.y + box.max.y) * 0.5
    const ink = createHullInkMaterial({ hullCentreY: centreY, outlinePx: 1.24, pixelRatio })
    trackMaterial(ink.material)
    inkHandles.push(ink)
    const inkMesh = new Mesh(geometry, ink.material)
    inkMesh.castShadow = false
    inkMesh.receiveShadow = false
    parent.add(inkMesh)
  }

  const addModel = (
    parent: Object3D,
    assetKey: ModelKey,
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
      const wood = materialName.endsWith('_timber') || materialName.endsWith('_deck')
      const surface = wood ? (materialName.endsWith('_deck') ? 'deck_dark' : 'hull') : materialName
      const mesh = new Mesh(
        geometry,
        modelMaterial(surface, {
          colorOverride: MODEL_ALBEDO[materialName],
          applyPlanks: true,
          shipLength: 16,
        }),
      )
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
      addModel(root, 'lighthouse')
      weatherFx.lighthouse(root)
    } else if (landmark.kind === 'fort') {
      addModel(root, 'fort')
    } else if (landmark.kind === 'jetty') {
      const { length, pierOffset } = harborLayout(landmark)
      // The 30 m Baku jetty has a 1.19 m deck and its lantern at local +Z.
      addModel(root, 'jetty', {
        position: new Vector3(0, QUAY_HEIGHT - 1.19, pierOffset),
        scale: new Vector3(landmark.size.x / 4.2, 1, length / 30),
      })
    } else if (landmark.kind === 'wreck-beached') {
      addModel(root, 'wreck', {
        position: new Vector3(0, -0.36, 0),
        rotation: new Vector3(0.12, 0, 0.62),
        ink: true,
      })
    }
  }

  const hulkRoot = new Group()
  hulkRoot.position.set(scenario.hulk.pos.x, scenario.hulk.pos.y, scenario.hulk.pos.z)
  hulkRoot.rotation.set(0, scenario.hulk.yaw, 0.17)
  scene.add(hulkRoot)
  addModel(hulkRoot, 'hulk', {
    position: new Vector3(0, -0.35, 0),
    ink: true,
  })
  let hulkSinkAge = 0

  // --- Gunnery targets & cannon VFX ----------------------------------------------------
  const cannonFx = createCannonFx(scene, scope)
  const targetMeshes = createTargetMeshes(
    scene,
    scope,
    scenario.targets.map((target) => ({
      id: target.id,
      kind: target.kind,
      pos: { x: target.pos.x, y: target.baseY, z: target.pos.z },
      yaw: target.yaw,
      floating: target.floating,
      maxHp: target.maxHp,
    })),
  )
  const targetVisualStates: TargetVisualState[] = scenario.targets.map((target) => ({
    id: target.id,
    hp: target.maxHp,
    maxHp: target.maxHp,
    hitFlashTicks: 0,
    destroyed: false,
  }))
  let activeAimPreview: CannonFxAimPreview | null = null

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
          : modelMaterial(materialName)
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

  weatherFx.lanterns(hullGroup, selectedPreset)
  const transform = hullTransform(config)
  const localWaterline = -transform.oy / Math.max(transform.sy, 0.001)
  const localWaterlineWidth = Math.max(0.16, draft * 0.12) / Math.max(transform.sy, 0.001)
  const palette = PRESET_HULL_PALETTE[selectedPreset] ?? {}
  const shipGroups = getMergedGroups(selectedPreset)
  for (const [materialName, geometry] of shipGroups) {
    const material = modelMaterial(materialName, {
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
    const mesh = new Mesh(geometry, modelMaterial(materialName))
    mesh.castShadow = false
    wheelSpin.add(mesh)
  }

  const helmStand = new Group()
  const hubReach = wheelRadius * 0.95
  helmStand.scale.set(wheelScale, wheelScale, hubReach / 0.95)
  wheelPivotNode.add(helmStand)
  for (const [materialName, geometry] of getMergedGroups('fittings', 'helmstand_')) {
    const mesh = new Mesh(geometry, modelMaterial(materialName))
    mesh.castShadow = false
    helmStand.add(mesh)
  }

  const rudderTransformSpec = rudderTransform(config)
  const rudderNode = new Group()
  rudderNode.position.copy(rudderTransformSpec.position)
  shipRoot.add(rudderNode)
  for (const [materialName, geometry] of getMergedGroups('fittings', 'rudder__')) {
    const mesh = new Mesh(geometry, modelMaterial(materialName))
    mesh.scale.copy(rudderTransformSpec.scale)
    mesh.castShadow = false
    rudderNode.add(mesh)
  }

  const gudgeon = new Group()
  gudgeon.position.copy(rudderTransformSpec.position)
  shipRoot.add(gudgeon)
  for (const [materialName, geometry] of getMergedGroups('fittings', 'rudder_gudgeon_')) {
    const mesh = new Mesh(geometry, modelMaterial(materialName))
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
      const mesh = new Mesh(geometry, modelMaterial(materialName))
      mesh.position.copy(position)
      mesh.scale.copy(scale)
      mesh.castShadow = castsShadow
      mesh.receiveShadow = true
      shipRoot.add(mesh)
    }
  }

  const sailGeometry = scope.track(buildSquareSailGeometry(20, 12))
  const squareOptions = {
    sailColor: SAIL_CANVAS,
    stripeColor: accent(selectedPreset),
    bandACenter: bandA(selectedPreset).center,
    bandAWidth: bandA(selectedPreset).width,
    bandBCenter: bandB(selectedPreset).center,
    bandBWidth: bandB(selectedPreset).width,
    belly: length * 0.069,
    luffPin: 0,
    clothMode: 1,
    flutterAmp: 0.14,
  }
  const sailMaterial = createSailMaterial({ ...squareOptions, windRose: true })
  const topsail = createSailMaterial({ ...squareOptions, belly: length * 0.044 })
  trackMaterial(sailMaterial.material)
  trackMaterial(topsail.material)

  const yardGeometry = getMergedFitting('yard_')
  const bowSprit = bowspritTip(config)
  const foreZ = foreMast.z
  const foreH = foreMast.height

  // The lower stay and two lateral braces meet the spar below the headsail.
  // They share the ship's rigging buffer and scale with the tuned hull.
  rigSegments.push({ a: new Vector3(0, deck * 0.42, -length * 0.5), b: bowSprit, radius: 0.024 })
  for (const side of [-1, 1]) {
    const z = -length * 0.327
    const x = hullSideAt(hullVerts, config, z, deck)
    rigSegments.push({ a: new Vector3(side * x, deck, z), b: bowSprit, radius: 0.016 })
  }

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
      let sailWidth = length * (tier === 0 ? 0.47 : 0.335)
      if (m === 2) sailWidth *= 0.82
      const sailHeight = mastH * (tier === 0 ? 0.32 : 0.208)

      const pivot = new Group()
      const yardOffset = -0.16
      pivot.position.set(0, yardY, mz)
      shipRoot.add(pivot)
      yardPivots.push(pivot)

      if (yardGeometry !== null) {
        const yard = new Mesh(yardGeometry, modelMaterial('mast_wood'))
        yard.scale.set((sailWidth * 1.16) / 1.06, 1, 1)
        yard.position.z = yardOffset
        yard.castShadow = true
        yard.receiveShadow = true
        pivot.add(yard)
        // Pivot about the mast so the two lifts stay pinned while the yard turns.
        const apex = new Vector3(0, mastH * (tier === 0 ? 0.17 : 0.155), 0)
        const lifts = buildRiggingGeometry(
          [-1, 1].map((side) => ({
            a: new Vector3(side * sailWidth * 0.552, 0, yardOffset),
            b: apex,
            radius: 0.0135,
          })),
        )
        if (lifts) pivot.add(new Mesh(scope.track(lifts), modelMaterial('port_dark')))
      }

      const sail = new Mesh(sailGeometry, tier === 0 ? sailMaterial.material : topsail.material)
      sail.scale.set(sailWidth, sailHeight, 1)
      sail.position.set(0, -0.05, yardOffset)
      sail.castShadow = true
      // Thin two-sided cloth self-shadows badly at grazing angles. Its folds and
      // transmission are lit in the sail shader, while it still shadows the deck.
      sail.receiveShadow = false
      pivot.add(sail)
    }

    for (const side of [-1, 1]) {
      const shrouds: Vector3[] = []
      const top = new Vector3(0, deck + mastH * 0.75, mz)
      for (const dz of [-0.057, 0.057]) {
        const landZ = mz + length * dz
        let landX = hullSideAt(hullVerts, config, landZ, deck + 0.05) + 0.06
        if (landX <= 0.06) {
          landX = sweepHalfWidth(selectedPreset, landZ, length, beam) + 0.06
        }
        const foot = new Vector3(side * landX, deck + 0.1, landZ)
        shrouds.push(foot)
        rigSegments.push({ a: top, b: foot, radius: 0.021 })
      }
      const [a, b] = shrouds
      if (a && b) {
        // Shrouds split at the crosstrees. Thicker short sections at deck
        // level suggest the paired deadeyes securing each line.
        for (const foot of [a, b]) {
          const block = foot.clone().lerp(top, 0.051)
          rigSegments.push({ a: foot, b: block, radius: 0.042 })
          rigSegments.push({ a: block, b: foot.clone().lerp(top, 0.068), radius: 0.068 })
        }
        const spreader = new Vector3(side * fat * 0.32, deck + mastH * 0.715, mz)
        rigSegments.push({
          a: spreader,
          b: new Vector3(0, deck + mastH * 0.956, mz),
          radius: 0.016,
        })
        if (m === masts.length - 1) {
          const landZ = length * 0.391
          const landX = hullSideAt(hullVerts, config, landZ, deck)
          rigSegments.push({
            a: new Vector3(0, deck + mastH * 0.956, mz),
            b: new Vector3(side * landX, deck, landZ),
            radius: 0.019,
          })
        }
        const steps = Math.floor(mastH * 1.38)
        for (let j = 1; j <= steps; j++) {
          const t = (j / (steps + 1)) * 0.76
          rigSegments.push({ a: a.clone().lerp(top, t), b: b.clone().lerp(top, t), radius: 0.012 })
        }
      }
    }
    const previous = masts[m - 1]
    rigSegments.push({
      a: new Vector3(0, deck + mastH * 0.95, mz),
      b: previous ? new Vector3(0, deck + previous.height * 0.74, previous.z) : bowSprit.clone(),
      radius: 0.022,
    })
  }

  // Headsails: luff pinned to the real forestay / inner stay, clew eased to leeward.
  const headsailInitialWind = new Vector3()
  const scenarioWindRad = (scenario.windToDeg * Math.PI) / 180
  headsailInitialWind.set(Math.sin(scenarioWindRad), 0, -Math.cos(scenarioWindRad))
  let headsailSide = headsailSideForWind(headsailInitialWind, scenario.spawnYaw, 1)

  const headsailCount = Math.max(1, headsails(selectedPreset))
  const headsailGeometry = scope.track(buildHeadsailGeometry(10, 12))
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
    cloth.receiveShadow = false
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
    const rigging = new Mesh(riggingGeometry, modelMaterial('port_dark'))
    rigging.castShadow = false
    rigging.receiveShadow = true
    shipRoot.add(rigging)
  }

  // Masthead pennants share one accent material and the same apparent-wind halo.
  const pennantLength = Math.max(1.2, length * 0.205)
  const pennantGeometry = scope.track(buildPennantGeometry(pennantLength, pennantLength * 0.2, 20))
  const pennantMaterial = createPennantMaterial({
    color: accent(selectedPreset),
    glow: emission(selectedPreset),
    flagLength: pennantLength,
  })
  trackMaterial(pennantMaterial.material)
  const pennants: Group[] = []
  let flyingGold = false
  const originalCloth = pennantMaterial.uniforms.uPennantColor.value.clone()
  const originalGlow = pennantMaterial.uniforms.uEmissionColor.value.clone()
  const goldCloth = new Vector3(1, 0.53, 0.035)
  const goldGlow = new Vector3(0.82, 0.32, 0.015)
  for (let m = 0; m < masts.length; m++) {
    const station = masts[m]
    if (station === undefined) continue
    const node = new Group()
    node.name = m === mainIndex ? 'WindPennant' : `WindPennant_${m}`
    node.position.set(0, deck + station.height - pennantLength * 0.1, station.z)
    shipRoot.add(node)
    const flag = new Mesh(pennantGeometry, pennantMaterial.material)
    flag.castShadow = false
    flag.receiveShadow = true
    node.add(flag)
    pennants.push(node)
  }

  // --- Wake & spray ---------------------------------------------------------------------

  const wakeMaterial = createWakeMaterial(maps.sea, air)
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

  const allSails = [sailMaterial, topsail, ...headsailMaterials]
  for (const m of [...allSails, pennantMaterial]) m.material.setupFog = createSurfaceFog(air.fog)
  const updateSailUniforms = (telemetry: Telemetry): void => {
    const billow = telemetry.sailBillow
    const luff = telemetry.sailLuff
    const reef = clamp(telemetry.sailHoist, 0.08, 1)
    const efficiency = telemetry.sailEfficiency
    for (const material of allSails) {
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
    weatherFx.update(camera)
    updateMarks()
    wildlife.update(hullPosition, hullQuaternion, world.getTelemetry().speedMs)
    skyMesh.position.set(camera.position.x, 0, camera.position.z)
  }

  const updateSun = (): void => {
    air.update(
      hullPosition.x,
      hullPosition.z,
      world.sim.elapsed,
      sky,
      oceanMat.uniforms,
      sun,
      hemisphere,
    )
    if (scene.fog instanceof FogExp2) {
      scene.fog.density = air.fog.density.value
      const hue = air.fog.color.value
      scene.fog.color.setRGB(hue.x, hue.y, hue.z)
    }
    sunTargetPosition.set(
      Math.round(hullPosition.x / SHADOW_SNAP) * SHADOW_SNAP,
      Math.round(hullPosition.y / SHADOW_SNAP) * SHADOW_SNAP,
      Math.round(hullPosition.z / SHADOW_SNAP) * SHADOW_SNAP,
    )
    sun.target.position.copy(sunTargetPosition)
    sun.position.copy(sunTargetPosition).addScaledVector(oceanMat.uniforms.uSunDir.value, 98)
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
      if (flyingGold !== options.gift.flying) {
        flyingGold = options.gift.flying
        pennantMaterial.uniforms.uPennantColor.value.copy(flyingGold ? goldCloth : originalCloth)
        pennantMaterial.uniforms.uEmissionColor.value.copy(flyingGold ? goldGlow : originalGlow)
        for (const node of pennants) node.scale.set(1, flyingGold ? 1.85 : 1, flyingGold ? 1.35 : 1)
      }
      const pose = tickWorld.getHullRenderPose(alpha)
      hullPosition.set(pose.pos.x, pose.pos.y, pose.pos.z)
      hullQuaternion.set(pose.quat.x, pose.quat.y, pose.quat.z, pose.quat.w)
      hullWorldMatrix.compose(hullPosition, hullQuaternion, ONE)
      // The waterline wash follows the interpolated hull, even with shadow maps disabled.
      const e = hullWorldMatrix.elements
      const forwardLength = Math.max(Math.hypot(e[8], e[10]), 0.001)
      oceanMat.uniforms.uHullPose.value.set(
        hullPosition.x,
        hullPosition.z,
        e[8] / forwardLength,
        e[10] / forwardLength,
      )
      oceanMat.uniforms.uSpeed.value = tickWorld.getTelemetry().speedMs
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

      // Sync target props, derelict hulk sink state, and pooled cannon VFX / aiming band.
      const simTargets = tickWorld.gunnery.targets
      let hulkDestroyed = false
      for (let i = 0; i < targetVisualStates.length && i < simTargets.length; i++) {
        const dst = targetVisualStates[i]
        const src = simTargets[i]
        if (dst === undefined || src === undefined) continue
        dst.hp = src.hp
        dst.maxHp = src.spec.maxHp
        dst.hitFlashTicks = src.hitFlashTicks
        dst.destroyed = src.destroyed
        if (src.spec.id === 'target-hulk' && src.destroyed) hulkDestroyed = true
      }
      const visualDt = paused ? 0 : frameDt
      targetMeshes.sync(
        targetVisualStates,
        tickWorld.sim.waveParams,
        tickWorld.sim.elapsed,
        visualDt,
      )
      if (hulkDestroyed) {
        hulkSinkAge = Math.min(2.2, hulkSinkAge + visualDt)
        const s = smoothstep(0, 2.2, hulkSinkAge)
        hulkRoot.position.y = scenario.hulk.pos.y - s * 2.2
        hulkRoot.rotation.z = 0.17 + s * 0.48
        hulkRoot.rotation.x = s * 0.18
      }

      if (gizmosVisible) {
        gizmos.update(hullWorldMatrix, config, tickWorld.sim.probes, tickWorld.getTelemetry())
      }

      const port = options.voyage.docked
      if (port) {
        // Frame the village over the moored hull, leaving room for the arrival note.
        const sign = port.heading === 90 ? 1 : -1
        const portrait = camera.aspect <= 1
        const short = window.innerHeight < 700
        const back = portrait
          ? Math.max(48, length * 2.85) * (short ? 1.1 : 1)
          : Math.max(38, length * 2.2)
        camera.up.set(0, 1, 0)
        camera.fov = portrait ? 54 : 50
        camera.position.set(
          port.x + sign * back * 0.91,
          portrait ? 15 : 13,
          port.z + sign * back * 0.42,
        )
        camera.lookAt(port.x - sign * 15, portrait ? 0.5 : 4, port.z - sign * 6.4)
        const w = camera.aspect * 1000
        camera.setViewOffset(
          w,
          1000,
          portrait ? 0 : w * (short ? 0.24 : 0.19),
          portrait ? (short ? 200 : 145) : 0,
          w,
          1000,
        )
      } else updateCamera(frameDt, orbitActive, paused)
      updateSun()
      updateSky()

      // After the camera: billboards and back-to-front smoke sorting read this frame's camera.
      cannonFx.sync(
        alpha,
        tickWorld.gunnery.balls,
        activeAimPreview,
        tickWorld.sim.waveParams,
        tickWorld.sim.elapsed,
        camera,
      )
    },

    advanceEffects(tickWorld, dt) {
      lastWorld = tickWorld
      const simTime = wrapTime(tickWorld.sim.elapsed)
      oceanMat.uniforms.uTime.value = simTime
      // Sample the same cloud cover as the deck and sky.
      const storm = tickWorld.sim.weather.local.cloud
      cannonFx.setStorm(storm)
      for (const material of allSails) material.uniforms.uTime.value = simTime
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
      cannonFx.consumeEvents(
        tickWorld.gunnery.lastEvents,
        tickWorld.sim.waveParams,
        tickWorld.sim.elapsed,
        tickWorld.sim.hull.vel,
      )
      cannonFx.advance(dt, telemetry.trueWindTo, tickWorld.gunnery.balls)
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

    getOrbitYaw: () => rig.getOrbitYaw(),

    setBroadsideSide(side) {
      rig.setBroadsideSide(side)
    },

    setAimFocus(aiming, side) {
      rig.setAimFocus(aiming, side)
    },

    addCameraShake(amount) {
      rig.addShake(amount)
    },

    setAimPreview(preview) {
      activeAimPreview = preview
    },

    snapCamera(tickWorld) {
      if (camera.view?.enabled) camera.clearViewOffset()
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
        for (const ink of inkHandles) ink.uniforms.outlinePx.value = 1.24 * pixelRatio
      }
    },

    dispose() {
      scene.clear()
      for (const mesh of oarInstanceMeshes) mesh.dispose()
      sweepOars.dispose()
      cannonFx.dispose()
      targetMeshes.dispose()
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
    const geometry = new CylinderGeometry(segment.radius, segment.radius, segmentLength, 5, 1, true)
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
