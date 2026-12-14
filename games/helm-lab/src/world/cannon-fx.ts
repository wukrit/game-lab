// Track A2: cannon visual effects for Helm Lab.
//
// One self-contained, pooled effects rig for the broadside gunnery loop:
//
//   * dark iron cannonballs on an `InstancedMesh` (interpolated prev -> pos),
//   * ivory/amber tracer streaks so a shot reads on a phone screen,
//   * soft additive camera-facing muzzle-flash cards (white-hot -> gold -> orange cooling ramp),
//   * camera-facing, per-instance-rotated cel smoke billboards sampling one shared procedural atlas
//     (`shaders/smoke.ts`), sorted back-to-front against the live camera,
//   * tall water splash columns plus expanding surface foam rings,
//   * tumbling timber shards and warm explosion sparks,
//   * the Black Flag water-projected broadside aiming band, trajectory arc and a fading
//     last-impact ghost ring.
//
// Everything is preallocated at construction and driven from `consumeEvents` / `advance` /
// `sync`, so no vector, matrix, quaternion, colour or geometry is allocated per tick or frame.
// `advance()` runs once per fixed simulation tick (deterministic); `sync()` is free to run at the
// rendered frame rate and only reads the stored pool state. Every geometry, material and
// `InstancedMesh` this module creates is tracked in the passed `ResourceScope`, so a 3x reset
// frees exactly its own GPU memory and leaves the shared Forma caches untouched.
//
// The aiming band samples the same `sampleFast()` Gerstner field as the ocean, buoyancy and wake,
// so the ribbon hugs the real swell instead of hovering over it. Its shader is branchless and
// uses `step` / `fract` dashes (never `fwidth`) so it is legal in both WebGPU and WebGL2 fallback.

import type { ResourceScope } from '@lab/core'
import { float, fract, mix, sin, smoothstep, step, uniform, uv, vec3, vec4 } from 'three/tsl'
import {
  BoxGeometry,
  BufferGeometry,
  type Camera,
  Color,
  ConeGeometry,
  DoubleSide,
  DynamicDrawUsage,
  Float32BufferAttribute,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicNodeMaterial,
  PlaneGeometry,
  Quaternion,
  RingGeometry,
  type Scene,
  SphereGeometry,
  type UniformNode,
  Vector3,
} from 'three/webgpu'
import { createCannonSmokeMaterial, createMuzzleFlashMaterial } from '../shaders/smoke.ts'
import { clamp } from '../sim/math.ts'
import { WaveSample } from '../sim/types.ts'
import { sampleFast, wrapTime } from '../sim/waves.ts'

/** The six-wave table (`buildParams`) is a plain `Float64Array`. */
export type WaveParams = Float64Array

export interface CannonFxVec3 {
  x: number
  y: number
  z: number
}

export type CannonFxCaliber = 'light' | 'medium' | 'heavy'

export interface CannonFxBall {
  alive: boolean
  pos: CannonFxVec3
  prevPos: CannonFxVec3
  vel: CannonFxVec3
  age: number
  caliber: CannonFxCaliber
}

export type CannonFxEventKind =
  | 'muzzle'
  | 'water-splash'
  | 'terrain-hit'
  | 'target-hit'
  | 'target-destroyed'
  | 'dry-fire'

export interface CannonFxEvent {
  kind: CannonFxEventKind
  pos: CannonFxVec3
  dir: CannonFxVec3
  caliber: CannonFxCaliber
}

export interface CannonFxAimPreview {
  visible: boolean
  origin: CannonFxVec3
  dir: CannonFxVec3
  landingPos: CannonFxVec3
  rangeM: number
  bandHalfWidthM: number
  awash: boolean
  reloading: boolean
  locked: boolean
  arcPoints: readonly CannonFxVec3[]
}

export interface CannonFx {
  /** All effect meshes live under this group, already added to the scene. */
  readonly root: Group
  /**
   * Spawn one batch of effects for a simulation tick.
   *
   * `hullVel` is the ship's own world velocity: muzzle jets inherit a fraction of it, so a shot
   * fired while making way trails back across the deck instead of hanging in world space.
   */
  consumeEvents(
    events: readonly CannonFxEvent[],
    waveParams: WaveParams,
    elapsed: number,
    hullVel?: CannonFxVec3,
  ): void
  /** Advance every pool by one fixed simulation tick. */
  advance(dt: number, windTo: CannonFxVec3, balls: readonly CannonFxBall[]): void
  /**
   * Draw the current state, interpolating cannonballs by `alpha`.
   *
   * Pass the live `camera` so the smoke billboards can be depth-sorted back-to-front with the
   * frame's own camera; omitting it keeps the pool order (and still renders correctly).
   */
  sync(
    alpha: number,
    balls: readonly CannonFxBall[],
    aim: CannonFxAimPreview | null,
    waveParams: WaveParams,
    elapsed: number,
    camera?: Camera,
  ): void
  /** Re-tint the powder smoke calm <-> squall in place (no shader recompile). */
  setStorm(storm: number): void
  /** Clear every live particle and hide the aim visuals without reallocating. */
  reset(): void
  /** Idempotent teardown; GPU resources are owned by the `ResourceScope`. */
  dispose(): void
}

export const MAX_CANNONBALLS = 24
export const MAX_TRACERS = 96
export const MAX_MUZZLE_FLASHES = 24
export const MAX_SMOKE_PUFFS = 192
export const MAX_SPLASH_PLUMES = 24
export const MAX_FOAM_RINGS = 24
export const MAX_DEBRIS = 96
export const MAX_ARC_POINTS = 64

const FLASH_LIFE = 0.13
const TRACER_LIFE = 0.36
const GHOST_LIFE = 2.5

/** True quadratic drag: `dv = -k |v| v dt`, integrated as `v *= 1 / (1 + k |v| dt)`. */
const SMOKE_DRAG = 0.85
/** Fraction of the ambient wind velocity the smoke steers toward, per second. */
const SMOKE_WIND_STEER = 0.45
/** Gentle buoyant rise (m/s^2) as the hot gas cools into a hanging cloud bank. */
const SMOKE_BUOYANCY = 0.42
/** Muzzle jets inherit this fraction of the hull's own velocity. */
const SMOKE_HULL_CARRY = 0.3
const TAU = Math.PI * 2
const ZERO_VEL: CannonFxVec3 = { x: 0, y: 0, z: 0 }

/** Aiming band palette: ready / locked / reloading / awash. */
const READY_HEX = 0xeef9ff
const LOCKED_HEX = 0xffd54f
const RELOADING_HEX = 0xffab40
const AWAW_HEX = 0xff4b4b

const READY = 0
const LOCKED = 1
const RELOADING = 2
const AWAW = 3

const HIDDEN_SCALE = 0.0001
const BAND_ROWS = 20
const BAND_HEIGHT_ABOVE_WATER = 0.42
const GHOST_HEIGHT_ABOVE_WATER = 0.32

function smooth01(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1)
  return t * t * (3 - 2 * t)
}

function colorVec(hex: number): Vector3 {
  const c = new Color(hex)
  return new Vector3(c.r, c.g, c.b)
}

function colorOf(hex: number): Color {
  return new Color(hex)
}

function caliberScale(caliber: CannonFxCaliber): number {
  if (caliber === 'light') return 0.9
  if (caliber === 'heavy') return 1.25
  return 1
}

export function createCannonFx(scene: Scene, scope: ResourceScope): CannonFx {
  const fx = new CannonFxPools(scope)
  scene.add(fx.root)
  return fx
}

class CannonFxPools implements CannonFx {
  readonly root = new Group()

  // --- Cannonballs ---------------------------------------------------------------------
  private readonly ballGeometry: SphereGeometry
  private readonly ballMaterial: MeshBasicNodeMaterial
  private readonly ballMesh: InstancedMesh

  // --- Tracer streaks ------------------------------------------------------------------
  private readonly tracerGeometry: PlaneGeometry
  private readonly tracerMaterial: MeshBasicNodeMaterial
  private readonly tracerMesh: InstancedMesh
  private readonly tracerActive = new Uint8Array(MAX_TRACERS)
  private readonly tracerAge = new Float64Array(MAX_TRACERS)
  private readonly tracerLife = new Float64Array(MAX_TRACERS)
  private readonly tracerPos = new Float64Array(MAX_TRACERS * 3)
  private readonly tracerDir = new Float64Array(MAX_TRACERS * 3)
  private readonly tracerLength = new Float64Array(MAX_TRACERS)
  private tracerCursor = 0

  // --- Muzzle flashes ------------------------------------------------------------------
  private readonly flashGeometry: PlaneGeometry
  private readonly flashMaterial: MeshBasicNodeMaterial
  private readonly flashMesh: InstancedMesh
  private readonly flashPosAttr: InstancedBufferAttribute
  private readonly flashAttr: InstancedBufferAttribute
  private readonly flashPosData: Float32Array
  private readonly flashData: Float32Array
  private readonly flashActive = new Uint8Array(MAX_MUZZLE_FLASHES)
  private readonly flashAge = new Float64Array(MAX_MUZZLE_FLASHES)
  private readonly flashPos = new Float64Array(MAX_MUZZLE_FLASHES * 3)
  private readonly flashScale = new Float64Array(MAX_MUZZLE_FLASHES)
  private readonly flashSpin = new Float64Array(MAX_MUZZLE_FLASHES)
  private flashCursor = 0

  // --- Smoke puffs ---------------------------------------------------------------------
  private readonly smokeGeometry: PlaneGeometry
  private readonly smokeMaterial: MeshBasicNodeMaterial
  private readonly applyStorm: (storm: number) => void
  private readonly smokeMesh: InstancedMesh
  private readonly smokePosAttr: InstancedBufferAttribute
  private readonly smokePuffAttr: InstancedBufferAttribute
  private readonly smokeSeedAttr: InstancedBufferAttribute
  /** GPU mirror of `smokePos` — `aPos` (world-space puff centre). */
  private readonly smokePosData: Float32Array
  /** GPU mirror — `aPuff` = (sizeX, sizeY, rotation, age01). */
  private readonly smokePuffData: Float32Array
  /** GPU mirror — `aSeed` = (seed, warmth, opacity, dark). */
  private readonly smokeSeedData: Float32Array
  private readonly smokeActive = new Uint8Array(MAX_SMOKE_PUFFS)
  /** `age = -delay` at spawn, so a puff can still be waiting for its jet to develop. */
  private readonly smokeAge = new Float64Array(MAX_SMOKE_PUFFS)
  private readonly smokeLife = new Float64Array(MAX_SMOKE_PUFFS)
  private readonly smokePos = new Float64Array(MAX_SMOKE_PUFFS * 3)
  private readonly smokeVel = new Float64Array(MAX_SMOKE_PUFFS * 3)
  private readonly smokeStartSize = new Float64Array(MAX_SMOKE_PUFFS)
  private readonly smokeEndSize = new Float64Array(MAX_SMOKE_PUFFS)
  private readonly smokeAspect = new Float64Array(MAX_SMOKE_PUFFS)
  private readonly smokeSpin = new Float64Array(MAX_SMOKE_PUFFS)
  private readonly smokeRot = new Float64Array(MAX_SMOKE_PUFFS)
  private readonly smokeOpacity = new Float32Array(MAX_SMOKE_PUFFS)
  private readonly smokeWarmth = new Float32Array(MAX_SMOKE_PUFFS)
  private readonly smokeDark = new Float32Array(MAX_SMOKE_PUFFS)
  private readonly smokeSeed = new Float32Array(MAX_SMOKE_PUFFS)
  /** Back-to-front sort scratch: instance order + camera depth, both preallocated. */
  private readonly smokeOrder = new Uint16Array(MAX_SMOKE_PUFFS)
  private readonly smokeDepth = new Float32Array(MAX_SMOKE_PUFFS)
  private smokeCursor = 0

  // --- Water splash plumes -------------------------------------------------------------
  private readonly plumeGeometry: ConeGeometry
  private readonly plumeMaterial: MeshBasicNodeMaterial
  private readonly plumeMesh: InstancedMesh
  private readonly plumeActive = new Uint8Array(MAX_SPLASH_PLUMES)
  private readonly plumeAge = new Float64Array(MAX_SPLASH_PLUMES)
  private readonly plumeLife = new Float64Array(MAX_SPLASH_PLUMES)
  private readonly plumePos = new Float64Array(MAX_SPLASH_PLUMES * 3)
  private readonly plumeVel = new Float64Array(MAX_SPLASH_PLUMES * 3)
  private readonly plumeScale = new Float64Array(MAX_SPLASH_PLUMES)
  private plumeCursor = 0

  // --- Surface foam rings --------------------------------------------------------------
  private readonly ringGeometry: RingGeometry
  private readonly ringMaterial: MeshBasicNodeMaterial
  private readonly ringMesh: InstancedMesh
  private readonly ringActive = new Uint8Array(MAX_FOAM_RINGS)
  private readonly ringAge = new Float64Array(MAX_FOAM_RINGS)
  private readonly ringLife = new Float64Array(MAX_FOAM_RINGS)
  private readonly ringPos = new Float64Array(MAX_FOAM_RINGS * 3)
  private readonly ringScale = new Float64Array(MAX_FOAM_RINGS)
  private ringCursor = 0

  // --- Timber shards & sparks ----------------------------------------------------------
  private readonly debrisGeometry: BoxGeometry
  private readonly debrisMaterial: MeshBasicNodeMaterial
  private readonly debrisMesh: InstancedMesh
  private readonly debrisActive = new Uint8Array(MAX_DEBRIS)
  private readonly debrisAge = new Float64Array(MAX_DEBRIS)
  private readonly debrisLife = new Float64Array(MAX_DEBRIS)
  private readonly debrisPos = new Float64Array(MAX_DEBRIS * 3)
  private readonly debrisVel = new Float64Array(MAX_DEBRIS * 3)
  private readonly debrisSize = new Float64Array(MAX_DEBRIS * 3)
  private readonly debrisQuat = new Float64Array(MAX_DEBRIS * 4)
  private readonly debrisSpin = new Float64Array(MAX_DEBRIS * 3)
  private readonly debrisTint = new Float64Array(MAX_DEBRIS * 3)
  private debrisCursor = 0

  // --- Aiming band / arc / ghost ring --------------------------------------------------
  private readonly bandGeometry: BufferGeometry
  private readonly bandPosition: Float32BufferAttribute
  private readonly bandPositions: Float32Array
  private readonly bandMaterial: MeshBasicNodeMaterial
  private readonly bandMesh: Mesh
  private readonly uPulse: UniformNode<'float'>
  private readonly uBandColor: UniformNode<'vec3'>
  private readonly bandColorVectors: readonly Vector3[]
  private readonly bandColors: readonly Color[]

  private readonly arcBeadGeometry: SphereGeometry
  private readonly arcBeadMaterial: MeshBasicNodeMaterial
  private readonly arcBeadMesh: InstancedMesh

  private readonly ghostGeometry: RingGeometry
  private readonly ghostMaterial: MeshBasicNodeMaterial
  private readonly ghostMesh: Mesh
  private readonly impactRingMaterial: MeshBasicNodeMaterial
  private readonly impactRingMesh: Mesh
  private ghostActive = false
  private ghostAge = 0
  private readonly ghostPos = new Float64Array(3)

  // --- Shared scratch (zero allocations per tick / frame) ------------------------------
  private readonly waveSample = new WaveSample()
  private readonly scratchDir = new Vector3()
  private readonly scratchScale = new Vector3()
  private readonly scratchQuat = new Quaternion()
  private readonly scratchMatrix = new Matrix4()
  private readonly scratchColor = new Color()
  private readonly scratchVec = new Vector3()
  private readonly scratchSide = new Vector3()
  private readonly scratchNormal = new Vector3()
  private readonly spinQuat = new Quaternion()
  private readonly hiddenMatrix = new Matrix4()
  private readonly hiddenColor = new Color(0, 0, 0)
  private readonly baseTracerColor = colorOf(0xffe6b8)
  private readonly basePlumeColor = colorOf(0xf4fdff)
  private readonly baseRingColor = colorOf(0xd9f6ff)

  private rngState = 0x9e3779b9
  private disposed = false

  constructor(scope: ResourceScope) {
    this.root.name = 'CannonFx'
    this.hiddenMatrix.makeScale(HIDDEN_SCALE, HIDDEN_SCALE, HIDDEN_SCALE).setPosition(0, -60, 0)

    this.ballGeometry = new SphereGeometry(0.21, 8, 6)
    this.ballMaterial = new MeshBasicNodeMaterial({ color: 0x24272c })
    this.ballMesh = new InstancedMesh(this.ballGeometry, this.ballMaterial, MAX_CANNONBALLS)
    this.configureInstanced(this.ballMesh, 'Cannonballs', false)
    this.root.add(this.ballMesh)

    this.tracerGeometry = new PlaneGeometry(1, 1)
    this.tracerMaterial = new MeshBasicNodeMaterial({
      color: 0xffe6b8,
      transparent: true,
      opacity: 0.86,
      depthWrite: false,
      side: DoubleSide,
    })
    this.tracerMesh = new InstancedMesh(this.tracerGeometry, this.tracerMaterial, MAX_TRACERS)
    this.configureInstanced(this.tracerMesh, 'CannonTracers')
    this.tracerMesh.renderOrder = 4
    this.root.add(this.tracerMesh)

    // --- Muzzle flashes ---------------------------------------------------------------
    // Camera-facing additive cards, replacing the old six-sided cone that read as a traffic cone
    // from every angle.
    const flashMaterial = createMuzzleFlashMaterial(scope)
    this.flashMaterial = flashMaterial.material
    this.flashGeometry = new PlaneGeometry(1, 1)
    this.flashPosData = new Float32Array(MAX_MUZZLE_FLASHES * 3)
    this.flashData = new Float32Array(MAX_MUZZLE_FLASHES * 4)
    this.flashPosAttr = new InstancedBufferAttribute(this.flashPosData, 3)
    this.flashPosAttr.setUsage(DynamicDrawUsage)
    this.flashAttr = new InstancedBufferAttribute(this.flashData, 4)
    this.flashAttr.setUsage(DynamicDrawUsage)
    this.flashGeometry.setAttribute('aFlashPos', this.flashPosAttr)
    this.flashGeometry.setAttribute('aFlash', this.flashAttr)
    this.flashMesh = new InstancedMesh(this.flashGeometry, this.flashMaterial, MAX_MUZZLE_FLASHES)
    this.configureInstanced(this.flashMesh, 'MuzzleFlashes', false)
    this.flashMesh.renderOrder = 5
    this.root.add(this.flashMesh)

    // --- Powder smoke ------------------------------------------------------------------
    // One world-space billboard quad per puff. The material builds the quad from the camera basis
    // in the vertex stage, so `instanceMatrix` is ignored entirely and the mesh stays at identity.
    const smokeMaterial = createCannonSmokeMaterial(scope)
    this.smokeMaterial = smokeMaterial.material
    this.applyStorm = smokeMaterial.setStorm
    this.smokeGeometry = new PlaneGeometry(1, 1)
    this.smokePosData = new Float32Array(MAX_SMOKE_PUFFS * 3)
    this.smokePuffData = new Float32Array(MAX_SMOKE_PUFFS * 4)
    this.smokeSeedData = new Float32Array(MAX_SMOKE_PUFFS * 4)
    this.smokePosAttr = new InstancedBufferAttribute(this.smokePosData, 3)
    this.smokePosAttr.setUsage(DynamicDrawUsage)
    this.smokePuffAttr = new InstancedBufferAttribute(this.smokePuffData, 4)
    this.smokePuffAttr.setUsage(DynamicDrawUsage)
    this.smokeSeedAttr = new InstancedBufferAttribute(this.smokeSeedData, 4)
    this.smokeSeedAttr.setUsage(DynamicDrawUsage)
    this.smokeGeometry.setAttribute('aPos', this.smokePosAttr)
    this.smokeGeometry.setAttribute('aPuff', this.smokePuffAttr)
    this.smokeGeometry.setAttribute('aSeed', this.smokeSeedAttr)
    this.smokeMesh = new InstancedMesh(this.smokeGeometry, this.smokeMaterial, MAX_SMOKE_PUFFS)
    this.configureInstanced(this.smokeMesh, 'PowderSmoke', false)
    this.smokeMesh.renderOrder = 2
    this.root.add(this.smokeMesh)

    this.plumeGeometry = new ConeGeometry(0.5, 1.8, 6)
    this.plumeMaterial = new MeshBasicNodeMaterial({
      color: 0xf4fdff,
      transparent: true,
      opacity: 0.86,
      depthWrite: false,
      side: DoubleSide,
    })
    this.plumeMesh = new InstancedMesh(this.plumeGeometry, this.plumeMaterial, MAX_SPLASH_PLUMES)
    this.configureInstanced(this.plumeMesh, 'SplashPlumes')
    this.plumeMesh.renderOrder = 3
    this.root.add(this.plumeMesh)

    this.ringGeometry = new RingGeometry(0.55, 1, 20)
    this.ringGeometry.rotateX(-Math.PI / 2)
    this.ringMaterial = new MeshBasicNodeMaterial({
      color: 0xd9f6ff,
      transparent: true,
      opacity: 0.7,
      depthWrite: false,
      side: DoubleSide,
    })
    this.ringMesh = new InstancedMesh(this.ringGeometry, this.ringMaterial, MAX_FOAM_RINGS)
    this.configureInstanced(this.ringMesh, 'SplashFoamRings')
    this.ringMesh.renderOrder = 2
    this.root.add(this.ringMesh)

    // A cube reads as a splinter when stretched; the same cube doubles as a warm spark.
    this.debrisGeometry = new BoxGeometry(1, 1, 1)
    this.debrisMaterial = new MeshBasicNodeMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
    })
    this.debrisMesh = new InstancedMesh(this.debrisGeometry, this.debrisMaterial, MAX_DEBRIS)
    this.configureInstanced(this.debrisMesh, 'TargetDebris')
    this.debrisMesh.renderOrder = 3
    this.root.add(this.debrisMesh)

    // --- Aiming band -----------------------------------------------------------------
    this.bandPositions = new Float32Array(BAND_ROWS * 2 * 3)
    this.bandGeometry = new BufferGeometry()
    this.bandPosition = new Float32BufferAttribute(this.bandPositions, 3)
    this.bandPosition.setUsage(DynamicDrawUsage)
    this.bandGeometry.setAttribute('position', this.bandPosition)
    this.bandGeometry.setAttribute('uv', new Float32BufferAttribute(this.buildBandUvs(), 2))
    this.bandGeometry.setIndex(this.buildBandIndices())
    this.bandGeometry.boundingSphere = null

    this.uPulse = uniform(0)
    this.uBandColor = uniform(colorVec(READY_HEX))
    this.bandColorVectors = [
      colorVec(READY_HEX),
      colorVec(LOCKED_HEX),
      colorVec(RELOADING_HEX),
      colorVec(AWAW_HEX),
    ]
    this.bandColors = [
      colorOf(READY_HEX),
      colorOf(LOCKED_HEX),
      colorOf(RELOADING_HEX),
      colorOf(AWAW_HEX),
    ]

    const pulse = this.uPulse
    const bandColor = this.uBandColor
    const uvNode = uv()
    const across = uvNode.x.sub(0.5).abs().mul(2)
    const along = uvNode.y
    const softFill = float(1).sub(smoothstep(0.68, 1, across))
    const edgeBand = smoothstep(0.68, 0.78, across).mul(
      float(1).sub(smoothstep(0.92, 0.99, across)),
    )
    const outerInk = smoothstep(0.9, 0.95, across).mul(float(1).sub(smoothstep(0.98, 1, across)))
    const dash = step(0.32, fract(along.mul(14).sub(pulse.mul(0.8))))
    const landing = smoothstep(0.84, 0.89, along).mul(float(1).sub(smoothstep(0.98, 1, along)))
    const pulseLevel = float(0.65).add(float(0.35).mul(sin(pulse.mul(6.0)).mul(0.5).add(0.5)))
    const edgeHot = edgeBand.mul(dash).mul(0.95)
    const hot = landing.mul(pulseLevel).add(edgeHot).clamp(0, 0.9)
    const brightMix = mix(bandColor, vec3(1, 1, 1), hot)
    const bandMix = mix(brightMix, vec3(0.03, 0.11, 0.2), outerInk.mul(0.85))
    const bandAlpha = softFill
      .mul(0.28)
      .add(edgeBand.mul(dash).mul(0.82))
      .add(landing.mul(pulseLevel).mul(0.75))
      .add(outerInk.mul(0.55))
      .clamp(0, 0.94)

    this.bandMaterial = new MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    })
    this.bandMaterial.colorNode = vec4(bandMix, bandAlpha)
    this.bandMesh = new Mesh(this.bandGeometry, this.bandMaterial)
    this.bandMesh.name = 'AimBand'
    this.bandMesh.frustumCulled = false
    this.bandMesh.renderOrder = 2
    this.bandMesh.visible = false
    this.root.add(this.bandMesh)

    // --- Trajectory arc beads (14 crisp 3D cel spheres — legible at every grazing angle & on phones) ---
    this.arcBeadGeometry = new SphereGeometry(0.32, 8, 6)
    this.arcBeadMaterial = new MeshBasicNodeMaterial({
      color: READY_HEX,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
    })
    this.arcBeadMesh = new InstancedMesh(this.arcBeadGeometry, this.arcBeadMaterial, MAX_ARC_POINTS)
    this.configureInstanced(this.arcBeadMesh, 'AimArcBeads', false)
    this.arcBeadMesh.renderOrder = 4
    this.arcBeadMesh.visible = false
    this.root.add(this.arcBeadMesh)

    // --- Last-impact ghost ring ------------------------------------------------------
    this.ghostGeometry = new RingGeometry(0.72, 1, 24)
    this.ghostGeometry.rotateX(-Math.PI / 2)
    this.ghostMaterial = new MeshBasicNodeMaterial({
      color: READY_HEX,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
      side: DoubleSide,
    })
    this.ghostMesh = new Mesh(this.ghostGeometry, this.ghostMaterial)
    this.ghostMesh.name = 'LastImpactGhost'
    this.ghostMesh.frustumCulled = false
    this.ghostMesh.renderOrder = 2
    this.ghostMesh.visible = false
    this.root.add(this.ghostMesh)

    // --- Live impact-zone ring (shares ghostGeometry, zero extra geometry allocation) ----
    this.impactRingMaterial = new MeshBasicNodeMaterial({
      color: READY_HEX,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
      side: DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    })
    this.impactRingMesh = new Mesh(this.ghostGeometry, this.impactRingMaterial)
    this.impactRingMesh.name = 'AimImpactRing'
    this.impactRingMesh.frustumCulled = false
    this.impactRingMesh.renderOrder = 3
    this.impactRingMesh.visible = false
    this.root.add(this.impactRingMesh)

    // --- GPU ownership ---------------------------------------------------------------
    scope.track(this.ballGeometry)
    scope.trackMaterial(this.ballMaterial)
    scope.track(this.ballMesh)
    scope.track(this.tracerGeometry)
    scope.trackMaterial(this.tracerMaterial)
    scope.track(this.tracerMesh)
    scope.track(this.flashGeometry)
    // The smoke/flash materials are tracked inside their factories (`shaders/smoke.ts`).
    scope.track(this.flashMesh)
    scope.track(this.smokeGeometry)
    scope.track(this.smokeMesh)
    scope.track(this.plumeGeometry)
    scope.trackMaterial(this.plumeMaterial)
    scope.track(this.plumeMesh)
    scope.track(this.ringGeometry)
    scope.trackMaterial(this.ringMaterial)
    scope.track(this.ringMesh)
    scope.track(this.debrisGeometry)
    scope.trackMaterial(this.debrisMaterial)
    scope.track(this.debrisMesh)
    scope.track(this.bandGeometry)
    scope.trackMaterial(this.bandMaterial)
    scope.track(this.arcBeadGeometry)
    scope.trackMaterial(this.arcBeadMaterial)
    scope.track(this.arcBeadMesh)
    scope.track(this.ghostGeometry)
    scope.trackMaterial(this.ghostMaterial)
    scope.trackMaterial(this.impactRingMaterial)

    this.reset()
  }

  private configureInstanced(mesh: InstancedMesh, name: string, withColor = true): void {
    mesh.name = name
    mesh.instanceMatrix.setUsage(DynamicDrawUsage)
    mesh.frustumCulled = false
    mesh.castShadow = false
    mesh.receiveShadow = false
    if (!withColor) return
    // Create the per-instance colour buffer once so every sync only writes values.
    for (let i = 0; i < mesh.count; i++) mesh.setColorAt(i, this.hiddenColor)
    if (mesh.instanceColor !== null) mesh.instanceColor.setUsage(DynamicDrawUsage)
  }

  private buildBandUvs(): Float32Array {
    const uvs = new Float32Array(BAND_ROWS * 2 * 2)
    for (let row = 0; row < BAND_ROWS; row++) {
      const t = row / (BAND_ROWS - 1)
      for (let col = 0; col < 2; col++) {
        const offset = (row * 2 + col) * 2
        uvs[offset] = col
        uvs[offset + 1] = t
      }
    }
    return uvs
  }

  private buildBandIndices(): number[] {
    const indices: number[] = []
    for (let row = 0; row < BAND_ROWS - 1; row++) {
      const a = row * 2
      const b = a + 1
      const c = a + 2
      const d = a + 3
      indices.push(a, c, b, b, c, d)
    }
    return indices
  }

  // --- Random & spawn helpers (construction only allocates the pools) ------------------

  private random(): number {
    this.rngState = (Math.imul(this.rngState, 1664525) + 1013904223) >>> 0
    return this.rngState / 4294967296
  }

  private spawnTracer(
    x: number,
    y: number,
    z: number,
    dirX: number,
    dirY: number,
    dirZ: number,
    speed: number,
  ): void {
    const index = this.tracerCursor
    const offset = index * 3
    this.tracerActive[index] = 1
    this.tracerAge[index] = 0
    this.tracerLife[index] = TRACER_LIFE * (0.85 + this.random() * 0.3)
    this.tracerPos[offset] = x
    this.tracerPos[offset + 1] = y
    this.tracerPos[offset + 2] = z
    this.tracerDir[offset] = dirX
    this.tracerDir[offset + 1] = dirY
    this.tracerDir[offset + 2] = dirZ
    this.tracerLength[index] = clamp(speed * 0.06, 0.55, 2.6)
    this.tracerCursor = (index + 1) % MAX_TRACERS
  }

  private spawnFlash(x: number, y: number, z: number, scale: number): void {
    const index = this.flashCursor
    const offset = index * 3
    this.flashActive[index] = 1
    this.flashAge[index] = 0
    this.flashPos[offset] = x
    this.flashPos[offset + 1] = y
    this.flashPos[offset + 2] = z
    this.flashScale[index] = scale
    this.flashSpin[index] = (this.random() * 2 - 1) * 0.9
    this.flashCursor = (index + 1) % MAX_MUZZLE_FLASHES
  }

  /**
   * Charge one smoke slot. All state lives in preallocated typed arrays; the GPU attributes are
   * rebuilt in `syncSmoke()`, where the live puffs are also depth-sorted.
   *
   * `delay` postpones the puff: it is spawned with `age = -delay` and stays collapsed to zero size
   * until its age crosses zero, which gives the muzzle jet its staggered roll.
   */
  private spawnSmoke(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    delay: number,
    life: number,
    startSize: number,
    endSize: number,
    aspect: number,
    spin: number,
    opacity: number,
    warmth: number,
    dark: number,
  ): void {
    const index = this.smokeCursor
    const offset = index * 3
    this.smokeActive[index] = 1
    this.smokeAge[index] = -delay
    this.smokeLife[index] = life
    this.smokePos[offset] = x
    this.smokePos[offset + 1] = y
    this.smokePos[offset + 2] = z
    this.smokeVel[offset] = vx
    this.smokeVel[offset + 1] = vy
    this.smokeVel[offset + 2] = vz
    this.smokeStartSize[index] = startSize
    this.smokeEndSize[index] = endSize
    this.smokeAspect[index] = aspect
    this.smokeSpin[index] = spin
    this.smokeRot[index] = (this.random() * 2 - 1) * Math.PI
    this.smokeOpacity[index] = opacity
    this.smokeWarmth[index] = warmth
    this.smokeDark[index] = dark
    this.smokeSeed[index] = this.random()
    this.smokeCursor = (index + 1) % MAX_SMOKE_PUFFS
  }

  private spawnPlume(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    life: number,
    scale: number,
  ): void {
    const index = this.plumeCursor
    const offset = index * 3
    this.plumeActive[index] = 1
    this.plumeAge[index] = 0
    this.plumeLife[index] = life
    this.plumePos[offset] = x
    this.plumePos[offset + 1] = y
    this.plumePos[offset + 2] = z
    this.plumeVel[offset] = vx
    this.plumeVel[offset + 1] = vy
    this.plumeVel[offset + 2] = vz
    this.plumeScale[index] = scale
    this.plumeCursor = (index + 1) % MAX_SPLASH_PLUMES
  }

  private spawnRing(x: number, y: number, z: number, life: number, scale: number): void {
    const index = this.ringCursor
    const offset = index * 3
    this.ringActive[index] = 1
    this.ringAge[index] = 0
    this.ringLife[index] = life
    this.ringPos[offset] = x
    this.ringPos[offset + 1] = y
    this.ringPos[offset + 2] = z
    this.ringScale[index] = scale
    this.ringCursor = (index + 1) % MAX_FOAM_RINGS
  }

  private spawnDebris(x: number, y: number, z: number, spark: boolean): void {
    const index = this.debrisCursor
    const offset = index * 3
    const quatOffset = index * 4
    this.debrisActive[index] = 1
    this.debrisAge[index] = 0
    this.debrisLife[index] = (spark ? 0.7 : 1.05) + this.random() * 0.6
    this.debrisPos[offset] = x
    this.debrisPos[offset + 1] = y
    this.debrisPos[offset + 2] = z

    const speed = spark ? 5 + this.random() * 4 : 2.6 + this.random() * 3.4
    const yaw = this.random() * Math.PI * 2
    const lift = spark ? 0.65 + this.random() * 0.65 : 0.35 + this.random() * 0.55
    const horizontal = Math.sqrt(Math.max(1 - lift * lift, 0))
    this.debrisVel[offset] = Math.cos(yaw) * horizontal * speed
    this.debrisVel[offset + 1] = lift * speed
    this.debrisVel[offset + 2] = Math.sin(yaw) * horizontal * speed

    this.debrisQuat[quatOffset] = 0
    this.debrisQuat[quatOffset + 1] = 0
    this.debrisQuat[quatOffset + 2] = 0
    this.debrisQuat[quatOffset + 3] = 1
    this.debrisSpin[offset] = (this.random() * 2 - 1) * 11
    this.debrisSpin[offset + 1] = (this.random() * 2 - 1) * 11
    this.debrisSpin[offset + 2] = (this.random() * 2 - 1) * 11

    if (spark) {
      const warm = this.random()
      this.debrisSize[offset] = 0.05 + this.random() * 0.08
      this.debrisSize[offset + 1] = 0.05 + this.random() * 0.08
      this.debrisSize[offset + 2] = 0.05 + this.random() * 0.08
      this.debrisTint[offset] = 1
      this.debrisTint[offset + 1] = 0.45 + warm * 0.42
      this.debrisTint[offset + 2] = 0.12 + warm * 0.18
    } else {
      this.debrisSize[offset] = 0.12 + this.random() * 0.2
      this.debrisSize[offset + 1] = 0.025 + this.random() * 0.03
      this.debrisSize[offset + 2] = 0.05 + this.random() * 0.07
      const tone = 0.75 + this.random() * 0.25
      this.debrisTint[offset] = 0.54 * tone
      this.debrisTint[offset + 1] = 0.35 * tone
      this.debrisTint[offset + 2] = 0.18 * tone
    }
    this.debrisCursor = (index + 1) % MAX_DEBRIS
  }

  // --- Event ingestion ----------------------------------------------------------------

  consumeEvents(
    events: readonly CannonFxEvent[],
    waveParams: WaveParams,
    elapsed: number,
    hullVel: CannonFxVec3 = ZERO_VEL,
  ): void {
    const wrapped = wrapTime(elapsed)
    // The ship's own velocity, shared into every puff. Computed once per event batch.
    const hullX = hullVel.x * SMOKE_HULL_CARRY
    const hullY = hullVel.y * SMOKE_HULL_CARRY
    const hullZ = hullVel.z * SMOKE_HULL_CARRY
    for (let e = 0; e < events.length; e++) {
      const event = events[e]
      if (event === undefined) continue
      const { pos, dir, caliber } = event
      const dirLen = Math.hypot(dir.x, dir.y, dir.z)
      const dx = dirLen > 1e-4 ? dir.x / dirLen : 0
      const dy = dirLen > 1e-4 ? dir.y / dirLen : 0
      const dz = dirLen > 1e-4 ? dir.z / dirLen : 1

      if (event.kind === 'muzzle') {
        const sizeScale = caliberScale(caliber)
        const flashBase = caliber === 'heavy' ? 1.95 : caliber === 'light' ? 1.35 : 1.65
        this.spawnFlash(pos.x + dx * 0.62, pos.y + dy * 0.62, pos.z + dz * 0.62, flashBase)
        // Quick orange sparks erupting out of the barrel mouth.
        for (let s = 0; s < 3; s++) {
          this.spawnDebris(pos.x + dx * 0.35, pos.y + 0.05, pos.z + dz * 0.35, true)
        }

        // 1) Two warm ember-core puffs hugging the mouth: the hot flash residue that lights the
        //    first of the cloud from within, then dies back into the body.
        for (let k = 0; k < 2; k++) {
          const j1 = this.random() * 2 - 1
          const j2 = this.random() * 2 - 1
          this.spawnSmoke(
            pos.x + dx * 0.34 + j1 * 0.1,
            pos.y + dy * 0.34 + 0.06 + j2 * 0.08,
            pos.z + dz * 0.34 + j2 * 0.1,
            dx * 1.6 + j1 * 0.4 + hullX,
            0.32 + j2 * 0.2 + hullY,
            dz * 1.6 + j1 * 0.4 + hullZ,
            k * 0.03,
            0.38,
            0.55 * sizeScale,
            1.15 * sizeScale,
            1,
            (this.random() * 2 - 1) * 0.3,
            0.92,
            1,
            0,
          )
        }

        // 2) Six fast muzzle-jet puffs: quadratic drag stalls them 2-3.5 m off the hull, so the
        //    jet reads as a punchy blast that dies rather than a ballistic spitball.
        for (let k = 0; k < 6; k++) {
          const r1 = this.random() * 2 - 1
          const r2 = this.random() * 2 - 1
          const r3 = this.random() * 2 - 1
          const speed = 15 + this.random() * 8
          this.spawnSmoke(
            pos.x + dx * 0.25 + r1 * 0.16,
            pos.y + 0.08 + r2 * 0.16,
            pos.z + dz * 0.25 + r3 * 0.16,
            dx * speed + r1 * 2.1 + hullX,
            dy * speed + 0.45 + r2 * 0.8 + hullY,
            dz * speed + r3 * 2.1 + hullZ,
            this.random() * 0.09,
            1.5 + this.random() * 0.5,
            (0.45 + this.random() * 0.1) * sizeScale,
            (1.65 + this.random() * 0.3) * sizeScale,
            1 + this.random() * 0.14,
            (this.random() * 2 - 1) * 0.35,
            0.84,
            0.3,
            0,
          )
        }

        // 3) Eight slow rolling deck-cloud and trailing-wisp puffs. They inherit the hull's way,
        //    drift downwind and grow into the bank that hangs over the gun deck.
        for (let k = 0; k < 8; k++) {
          const r1 = this.random() * 2 - 1
          const r2 = this.random() * 2 - 1
          const r3 = this.random() * 2 - 1
          const speed = 2.5 + this.random() * 3
          const stretch =
            this.random() < 0.45 ? 1.25 + this.random() * 0.25 : 1 + this.random() * 0.1
          this.spawnSmoke(
            pos.x + dx * (0.35 + this.random() * 0.85) + r1 * 0.32,
            pos.y + 0.12 + r2 * 0.3,
            pos.z + dz * (0.35 + this.random() * 0.85) + r3 * 0.32,
            dx * speed + r1 * 1.3 + hullX,
            0.6 + this.random() * 0.75 + hullY,
            dz * speed + r3 * 1.3 + hullZ,
            0.05 + this.random() * 0.11,
            2.5 + this.random() * 0.9,
            (0.85 + this.random() * 0.2) * sizeScale,
            (2.35 + this.random() * 0.4) * sizeScale,
            stretch,
            (this.random() * 2 - 1) * 0.45,
            0.8,
            0.12,
            0,
          )
        }
      } else if (event.kind === 'water-splash') {
        if (waveParams.length > 0) {
          sampleFast(waveParams, pos.x, pos.z, wrapped, this.waveSample)
        } else {
          this.waveSample.height = pos.y
        }
        const baseY = this.waveSample.height
        const plumes = 3 + (this.random() > 0.6 ? 1 : 0)
        for (let k = 0; k < plumes; k++) {
          const r1 = this.random() * 2 - 1
          const r2 = this.random() * 2 - 1
          this.spawnPlume(
            pos.x + r1 * 0.9,
            baseY + 0.5,
            pos.z + r2 * 0.9,
            r1 * 1.4,
            3.6 + this.random() * 2.4,
            r2 * 1.4,
            0.8 + this.random() * 0.35,
            0.5 + this.random() * 0.45,
          )
        }
        this.spawnRing(pos.x, baseY, pos.z, 1.7 + this.random() * 0.5, 0.9 + this.random() * 0.4)
        this.ghostActive = true
        this.ghostAge = 0
        this.ghostPos[0] = pos.x
        this.ghostPos[1] = pos.z
      } else if (event.kind === 'terrain-hit') {
        for (let k = 0; k < 4; k++) {
          this.spawnDebris(pos.x, pos.y + 0.1, pos.z, false)
        }
        // Warm sand/stone dust: fast to bloom, low rise, a third of the way to umber.
        for (let k = 0; k < 4; k++) {
          const r1 = this.random() * 2 - 1
          const r2 = this.random() * 2 - 1
          this.spawnSmoke(
            pos.x + r1 * 0.7,
            pos.y + 0.2,
            pos.z + r2 * 0.7,
            (this.random() * 2 - 1) * 1.1,
            0.35 + this.random() * 0.5,
            (this.random() * 2 - 1) * 1.1,
            this.random() * 0.05,
            1.1 + this.random() * 0.6,
            0.75 + this.random() * 0.25,
            1.15 + this.random() * 0.2,
            1 + this.random() * 0.15,
            (this.random() * 2 - 1) * 0.3,
            0.78,
            0.18,
            0.35,
          )
        }
      } else if (event.kind === 'target-hit') {
        for (let k = 0; k < 10; k++) {
          this.spawnDebris(pos.x, pos.y + 0.2, pos.z, k % 5 === 0)
        }
        // Crisp splinter/powder puffs, slightly stretched along the ball's impact heading.
        for (let k = 0; k < 3; k++) {
          const r1 = this.random() * 2 - 1
          const r2 = this.random() * 2 - 1
          this.spawnSmoke(
            pos.x + r1 * 0.35,
            pos.y + 0.25 + r2 * 0.25,
            pos.z + r2 * 0.35,
            dx * 0.6 + r1 * 0.7,
            0.55 + this.random() * 0.5,
            dz * 0.6 + r2 * 0.7,
            this.random() * 0.04,
            1.2 + this.random() * 0.6,
            0.8 + this.random() * 0.25,
            1.35 + this.random() * 0.15,
            1.15 + this.random() * 0.2,
            (this.random() * 2 - 1) * 0.4,
            0.84,
            0.12,
            0.3,
          )
        }
      } else if (event.kind === 'target-destroyed') {
        for (let k = 0; k < 28; k++) {
          this.spawnDebris(pos.x, pos.y + 0.3, pos.z, k % 3 === 0)
        }
        // Tall dark-umber fire-smoke column: slow heavy rise, long life, near-full dark blend.
        for (let k = 0; k < 12; k++) {
          const r1 = this.random() * 2 - 1
          const r2 = this.random() * 2 - 1
          this.spawnSmoke(
            pos.x + r1 * 1.4,
            pos.y + 0.35 + this.random() * 0.9,
            pos.z + r2 * 1.4,
            (this.random() * 2 - 1) * 1.2,
            1.6 + this.random() * 0.6,
            (this.random() * 2 - 1) * 1.2,
            this.random() * 0.08,
            2.6 + this.random() * 0.8,
            1.8 + this.random() * 0.9,
            3.4 + this.random() * 1.0,
            1 + this.random() * 0.18,
            (this.random() * 2 - 1) * 0.25,
            0.88,
            0.35,
            0.85,
          )
        }
        // Four bright embers glowing inside the base of the column.
        for (let k = 0; k < 4; k++) {
          const r1 = this.random() * 2 - 1
          const r2 = this.random() * 2 - 1
          this.spawnSmoke(
            pos.x + r1 * 0.8,
            pos.y + 0.3 + this.random() * 0.5,
            pos.z + r2 * 0.8,
            r1 * 0.8,
            0.9 + this.random() * 0.8,
            r2 * 0.8,
            this.random() * 0.1,
            0.9 + this.random() * 0.4,
            0.6 + this.random() * 0.2,
            1.1 + this.random() * 0.35,
            1,
            (this.random() * 2 - 1) * 0.3,
            0.92,
            1,
            0.1,
          )
        }
        this.spawnFlash(pos.x, pos.y + 0.8, pos.z, 3.2)
      } else if (event.kind === 'dry-fire') {
        // A damp squib: two small, muted, low-opacity puffs with no flash and no glow.
        for (let k = 0; k < 2; k++) {
          const r1 = this.random() * 2 - 1
          const r2 = this.random() * 2 - 1
          this.spawnSmoke(
            pos.x + dx * 0.2 + r1 * 0.1,
            pos.y + 0.1 + r2 * 0.08,
            pos.z + dz * 0.2 + r2 * 0.1,
            dx * 0.25 + r1 * 0.2,
            0.22 + this.random() * 0.15,
            dz * 0.25 + r2 * 0.2,
            k * 0.04,
            0.65,
            0.3 + this.random() * 0.08,
            0.5 + this.random() * 0.05,
            1,
            (this.random() * 2 - 1) * 0.2,
            0.55,
            0,
            0.18,
          )
        }
      }
    }
  }

  // --- Fixed-tick advance -------------------------------------------------------------

  advance(dt: number, windTo: CannonFxVec3, balls: readonly CannonFxBall[]): void {
    const step = Math.max(dt, 0)

    this.ageTracers(step)
    this.spawnBallTracers(balls)
    this.ageFlashes(step)
    this.ageSmoke(step, windTo)
    this.agePlumes(step)
    this.ageRings(step)
    this.ageDebris(step)

    if (this.ghostActive) {
      this.ghostAge += step
      if (this.ghostAge >= GHOST_LIFE) this.ghostActive = false
    }
  }

  private spawnBallTracers(balls: readonly CannonFxBall[]): void {
    const count = Math.min(balls.length, MAX_CANNONBALLS)
    for (let i = 0; i < count; i++) {
      const ball = balls[i]
      if (ball === undefined || !ball.alive) continue
      const speed = Math.hypot(ball.vel.x, ball.vel.y, ball.vel.z)
      if (speed < 4) continue
      this.spawnTracer(
        ball.pos.x,
        ball.pos.y,
        ball.pos.z,
        ball.vel.x / speed,
        ball.vel.y / speed,
        ball.vel.z / speed,
        speed,
      )
    }
  }

  private ageTracers(dt: number): void {
    for (let i = 0; i < MAX_TRACERS; i++) {
      if (this.tracerActive[i] === 0) continue
      const age = (this.tracerAge[i] ?? 0) + dt
      this.tracerAge[i] = age
      if (age >= (this.tracerLife[i] ?? TRACER_LIFE)) this.tracerActive[i] = 0
    }
  }

  private ageFlashes(dt: number): void {
    for (let i = 0; i < MAX_MUZZLE_FLASHES; i++) {
      if (this.flashActive[i] === 0) continue
      const age = (this.flashAge[i] ?? 0) + dt
      this.flashAge[i] = age
      if (age >= FLASH_LIFE) this.flashActive[i] = 0
    }
  }

  private ageSmoke(dt: number, windTo: CannonFxVec3): void {
    // Everything that is constant across the pool is computed once per tick: wind steering
    // (wind blows *toward* `windTo`) and the gentle buoyant lift of the cooling gas.
    const windX = windTo.x * SMOKE_WIND_STEER * dt
    const windZ = windTo.z * SMOKE_WIND_STEER * dt
    const lift = SMOKE_BUOYANCY * dt
    for (let i = 0; i < MAX_SMOKE_PUFFS; i++) {
      if (this.smokeActive[i] === 0) continue
      const age = (this.smokeAge[i] ?? 0) + dt
      this.smokeAge[i] = age
      // Delayed puffs stay frozen at the muzzle until their staggered slot opens.
      if (age < 0) continue
      if (age >= (this.smokeLife[i] ?? 1)) {
        this.smokeActive[i] = 0
        continue
      }
      const offset = i * 3
      const vx = this.smokeVel[offset] ?? 0
      const vy = this.smokeVel[offset + 1] ?? 0
      const vz = this.smokeVel[offset + 2] ?? 0
      const speed = Math.sqrt(vx * vx + vy * vy + vz * vz)
      // True quadratic drag: dv/dt = -k |v| v integrated semi-implicitly, so a 20 m/s muzzle jet
      // sheds most of its speed inside the first half second and stalls 2-3.5 m off the hull.
      const drag = 1 / (1 + SMOKE_DRAG * speed * dt)
      const nx = (vx + windX) * drag
      const ny = (vy + lift) * drag
      const nz = (vz + windZ) * drag
      this.smokeVel[offset] = nx
      this.smokeVel[offset + 1] = ny
      this.smokeVel[offset + 2] = nz
      this.smokePos[offset] = (this.smokePos[offset] ?? 0) + nx * dt
      this.smokePos[offset + 1] = (this.smokePos[offset + 1] ?? 0) + ny * dt
      this.smokePos[offset + 2] = (this.smokePos[offset + 2] ?? 0) + nz * dt

      // Slow per-puff roll, wrapped so the stored angle never drifts in magnitude.
      let rot = (this.smokeRot[i] ?? 0) + (this.smokeSpin[i] ?? 0) * dt
      if (rot > Math.PI) rot -= TAU
      else if (rot < -Math.PI) rot += TAU
      this.smokeRot[i] = rot
    }
  }

  private agePlumes(dt: number): void {
    for (let i = 0; i < MAX_SPLASH_PLUMES; i++) {
      if (this.plumeActive[i] === 0) continue
      const age = (this.plumeAge[i] ?? 0) + dt
      this.plumeAge[i] = age
      if (age >= (this.plumeLife[i] ?? 1)) {
        this.plumeActive[i] = 0
        continue
      }
      const offset = i * 3
      const vy = (this.plumeVel[offset + 1] ?? 0) - 9.81 * 0.55 * dt
      this.plumeVel[offset + 1] = vy
      this.plumePos[offset] = (this.plumePos[offset] ?? 0) + (this.plumeVel[offset] ?? 0) * dt
      this.plumePos[offset + 1] = (this.plumePos[offset + 1] ?? 0) + vy * dt
      this.plumePos[offset + 2] =
        (this.plumePos[offset + 2] ?? 0) + (this.plumeVel[offset + 2] ?? 0) * dt
    }
  }

  private ageRings(dt: number): void {
    for (let i = 0; i < MAX_FOAM_RINGS; i++) {
      if (this.ringActive[i] === 0) continue
      const age = (this.ringAge[i] ?? 0) + dt
      this.ringAge[i] = age
      if (age >= (this.ringLife[i] ?? 2)) this.ringActive[i] = 0
    }
  }

  private ageDebris(dt: number): void {
    for (let i = 0; i < MAX_DEBRIS; i++) {
      if (this.debrisActive[i] === 0) continue
      const age = (this.debrisAge[i] ?? 0) + dt
      this.debrisAge[i] = age
      if (age >= (this.debrisLife[i] ?? 1.2)) {
        this.debrisActive[i] = 0
        continue
      }
      const offset = i * 3
      const quatOffset = i * 4
      const vy = (this.debrisVel[offset + 1] ?? 0) - 9.81 * 0.85 * dt
      this.debrisVel[offset + 1] = vy
      this.debrisPos[offset] = (this.debrisPos[offset] ?? 0) + (this.debrisVel[offset] ?? 0) * dt
      this.debrisPos[offset + 1] = (this.debrisPos[offset + 1] ?? 0) + vy * dt
      this.debrisPos[offset + 2] =
        (this.debrisPos[offset + 2] ?? 0) + (this.debrisVel[offset + 2] ?? 0) * dt

      this.scratchVec.set(
        this.debrisSpin[offset] ?? 0,
        this.debrisSpin[offset + 1] ?? 0,
        this.debrisSpin[offset + 2] ?? 0,
      )
      const spinLength = this.scratchVec.length()
      if (spinLength > 1e-4) {
        this.scratchVec.multiplyScalar(1 / spinLength)
        this.spinQuat.setFromAxisAngle(this.scratchVec, spinLength * dt)
        this.scratchQuat.set(
          this.debrisQuat[quatOffset] ?? 0,
          this.debrisQuat[quatOffset + 1] ?? 0,
          this.debrisQuat[quatOffset + 2] ?? 0,
          this.debrisQuat[quatOffset + 3] ?? 1,
        )
        this.scratchQuat.multiply(this.spinQuat)
        this.debrisQuat[quatOffset] = this.scratchQuat.x
        this.debrisQuat[quatOffset + 1] = this.scratchQuat.y
        this.debrisQuat[quatOffset + 2] = this.scratchQuat.z
        this.debrisQuat[quatOffset + 3] = this.scratchQuat.w
      }
    }
  }

  // --- Render sync --------------------------------------------------------------------

  sync(
    alpha: number,
    balls: readonly CannonFxBall[],
    aim: CannonFxAimPreview | null,
    waveParams: WaveParams,
    elapsed: number,
    camera?: Camera,
  ): void {
    this.syncBalls(alpha, balls)
    this.syncAim(aim, waveParams, elapsed)
    this.syncTracers()
    this.syncFlashes()
    this.syncSmoke(camera)
    this.syncPlumes()
    this.syncRings()
    this.syncDebris()
    this.syncGhost(waveParams, elapsed)
  }

  setStorm(storm: number): void {
    this.applyStorm(storm)
  }

  private syncBalls(alpha: number, balls: readonly CannonFxBall[]): void {
    const blend = clamp(alpha, 0, 1)
    const count = Math.min(balls.length, MAX_CANNONBALLS)
    for (let i = 0; i < MAX_CANNONBALLS; i++) {
      const ball = i < count ? balls[i] : undefined
      if (ball === undefined || !ball.alive) {
        this.ballMesh.setMatrixAt(i, this.hiddenMatrix)
        continue
      }
      const x = ball.prevPos.x + (ball.pos.x - ball.prevPos.x) * blend
      const y = ball.prevPos.y + (ball.pos.y - ball.prevPos.y) * blend
      const z = ball.prevPos.z + (ball.pos.z - ball.prevPos.z) * blend
      const scale = caliberScale(ball.caliber)
      this.scratchMatrix.makeScale(scale, scale, scale).setPosition(x, y, z)
      this.ballMesh.setMatrixAt(i, this.scratchMatrix)
    }
    this.ballMesh.instanceMatrix.needsUpdate = true
  }

  private syncTracers(): void {
    for (let i = 0; i < MAX_TRACERS; i++) {
      if (this.tracerActive[i] === 0) {
        this.tracerMesh.setMatrixAt(i, this.hiddenMatrix)
        this.tracerMesh.setColorAt(i, this.hiddenColor)
        continue
      }
      const offset = i * 3
      const age = this.tracerAge[i] ?? 0
      const life = this.tracerLife[i] ?? TRACER_LIFE
      const t = clamp(age / life, 0, 1)
      const dirX = this.tracerDir[offset] ?? 0
      const dirY = this.tracerDir[offset + 1] ?? 1
      const dirZ = this.tracerDir[offset + 2] ?? 0
      this.scratchDir.set(dirX, dirY, dirZ)
      this.scratchSide.set(dirZ, 0, -dirX)
      if (this.scratchSide.lengthSq() < 1e-6) this.scratchSide.set(1, 0, 0)
      this.scratchSide.normalize()
      this.scratchNormal.crossVectors(this.scratchSide, this.scratchDir).normalize()
      const width = (0.1 + 0.09 * (1 - t)) * (1 - t * 0.55)
      const length = (this.tracerLength[i] ?? 1) * (1 - t * 0.65)
      this.scratchSide.multiplyScalar(width)
      this.scratchDir.multiplyScalar(length)
      this.scratchMatrix.makeBasis(this.scratchSide, this.scratchDir, this.scratchNormal)
      this.scratchMatrix.setPosition(
        this.tracerPos[offset] ?? 0,
        this.tracerPos[offset + 1] ?? 0,
        this.tracerPos[offset + 2] ?? 0,
      )
      this.tracerMesh.setMatrixAt(i, this.scratchMatrix)
      this.scratchColor.copy(this.baseTracerColor).multiplyScalar(0.45 + 0.55 * (1 - t))
      this.tracerMesh.setColorAt(i, this.scratchColor)
    }
    this.tracerMesh.instanceMatrix.needsUpdate = true
    if (this.tracerMesh.instanceColor !== null) this.tracerMesh.instanceColor.needsUpdate = true
  }

  private syncFlashes(): void {
    let live = 0
    for (let i = 0; i < MAX_MUZZLE_FLASHES; i++) {
      if (this.flashActive[i] === 0) continue
      const o3 = live * 3
      const o4 = live * 4
      const p3 = i * 3
      const age = this.flashAge[i] ?? 0
      const t = clamp(age / FLASH_LIFE, 0, 1)
      const fade = 1 - t
      const scale = (this.flashScale[i] ?? 1) * (0.75 + 0.5 * fade)
      this.flashPosData[o3] = this.flashPos[p3] ?? 0
      this.flashPosData[o3 + 1] = this.flashPos[p3 + 1] ?? 0
      this.flashPosData[o3 + 2] = this.flashPos[p3 + 2] ?? 0
      this.flashData[o4] = scale
      this.flashData[o4 + 1] = scale * (0.92 + 0.16 * fade)
      this.flashData[o4 + 2] = (this.flashSpin[i] ?? 0) + t * 1.2
      this.flashData[o4 + 3] = t
      live++
    }
    this.flashMesh.count = live
    this.flashMesh.visible = live > 0
    if (live > 0) {
      this.flashPosAttr.needsUpdate = true
      this.flashAttr.needsUpdate = true
    }
  }

  /**
   * Collect live puffs and insertion-sort them back-to-front against the live camera.
   *
   * Zero allocations: the order and depth arrays are preallocated fields, and the camera forward
   * axis is read straight out of `matrixWorld`. Returns the number of live puffs.
   */
  private collectLiveSmoke(camera?: Camera): number {
    const order = this.smokeOrder
    const depths = this.smokeDepth
    let count = 0

    if (camera === undefined) {
      for (let i = 0; i < MAX_SMOKE_PUFFS; i++) {
        if (this.smokeActive[i] === 0) continue
        const age = this.smokeAge[i] ?? 0
        if (age < 0 || age >= (this.smokeLife[i] ?? 1)) continue
        order[count] = i
        count++
      }
      return count
    }

    camera.updateMatrixWorld()
    const m = camera.matrixWorld.elements
    // A Three camera looks down its local -Z, so world forward is the negated third column.
    const fx = -(m[8] ?? 0)
    const fy = -(m[9] ?? 0)
    const fz = -(m[10] ?? 0)
    const px = camera.position.x
    const py = camera.position.y
    const pz = camera.position.z

    for (let i = 0; i < MAX_SMOKE_PUFFS; i++) {
      if (this.smokeActive[i] === 0) continue
      const age = this.smokeAge[i] ?? 0
      if (age < 0 || age >= (this.smokeLife[i] ?? 1)) continue
      const o3 = i * 3
      const dx = (this.smokePos[o3] ?? 0) - px
      const dy = (this.smokePos[o3 + 1] ?? 0) - py
      const dz = (this.smokePos[o3 + 2] ?? 0) - pz
      order[count] = i
      depths[count] = dx * fx + dy * fy + dz * fz
      count++
    }

    // Insertion sort descending by positive forward depth: farthest puff (largest depth) draws first.
    for (let a = 1; a < count; a++) {
      const idx = order[a] ?? 0
      const depth = depths[a] ?? 0
      let b = a - 1
      while (b >= 0 && (depths[b] ?? 0) < depth) {
        depths[b + 1] = depths[b] ?? 0
        order[b + 1] = order[b] ?? 0
        b--
      }
      depths[b + 1] = depth
      order[b + 1] = idx
    }
    return count
  }

  private syncSmoke(camera?: Camera): void {
    const live = this.collectLiveSmoke(camera)
    this.smokeMesh.count = live
    this.smokeMesh.visible = live > 0
    if (live === 0) return

    for (let slot = 0; slot < live; slot++) {
      const o3 = slot * 3
      const o4 = slot * 4
      const i = this.smokeOrder[slot] ?? 0
      const puff = i * 3
      const age = this.smokeAge[i] ?? 0
      const life = this.smokeLife[i] ?? 1
      const t = clamp(age / life, 0, 1)
      // Fast initial bloom, then a slow hold: expansion is finished by 60% of life.
      const growth = clamp(t / 0.6, 0, 1)
      const ease = 1 - (1 - growth) * (1 - growth)
      const start = this.smokeStartSize[i] ?? 0.5
      const end = this.smokeEndSize[i] ?? 1
      const size = start + (end - start) * ease
      const aspect = this.smokeAspect[i] ?? 1
      this.smokePosData[o3] = this.smokePos[puff] ?? 0
      this.smokePosData[o3 + 1] = this.smokePos[puff + 1] ?? 0
      this.smokePosData[o3 + 2] = this.smokePos[puff + 2] ?? 0
      this.smokePuffData[o4] = size * aspect
      this.smokePuffData[o4 + 1] = size
      this.smokePuffData[o4 + 2] = this.smokeRot[i] ?? 0
      this.smokePuffData[o4 + 3] = t
      this.smokeSeedData[o4] = this.smokeSeed[i] ?? 0
      this.smokeSeedData[o4 + 1] = this.smokeWarmth[i] ?? 0
      this.smokeSeedData[o4 + 2] = this.smokeOpacity[i] ?? 1
      this.smokeSeedData[o4 + 3] = this.smokeDark[i] ?? 0
    }
    this.smokePosAttr.needsUpdate = true
    this.smokePuffAttr.needsUpdate = true
    this.smokeSeedAttr.needsUpdate = true
  }

  private syncPlumes(): void {
    for (let i = 0; i < MAX_SPLASH_PLUMES; i++) {
      if (this.plumeActive[i] === 0) {
        this.plumeMesh.setMatrixAt(i, this.hiddenMatrix)
        this.plumeMesh.setColorAt(i, this.hiddenColor)
        continue
      }
      const offset = i * 3
      const t = clamp((this.plumeAge[i] ?? 0) / (this.plumeLife[i] ?? 1), 0, 1)
      const fade = 1 - smooth01(0.55, 1, t)
      const base = this.plumeScale[i] ?? 0.6
      const radius = base * (0.8 + 0.6 * t) * fade
      const height = base * (2.4 + 1.6 * Math.sin(Math.min(t * Math.PI, Math.PI)))
      this.scratchMatrix
        .makeScale(radius, height, radius)
        .setPosition(
          this.plumePos[offset] ?? 0,
          this.plumePos[offset + 1] ?? 0,
          this.plumePos[offset + 2] ?? 0,
        )
      this.plumeMesh.setMatrixAt(i, this.scratchMatrix)
      this.scratchColor.copy(this.basePlumeColor).multiplyScalar(0.7 + 0.3 * (1 - t))
      this.plumeMesh.setColorAt(i, this.scratchColor)
    }
    this.plumeMesh.instanceMatrix.needsUpdate = true
    if (this.plumeMesh.instanceColor !== null) this.plumeMesh.instanceColor.needsUpdate = true
  }

  private syncRings(): void {
    for (let i = 0; i < MAX_FOAM_RINGS; i++) {
      if (this.ringActive[i] === 0) {
        this.ringMesh.setMatrixAt(i, this.hiddenMatrix)
        this.ringMesh.setColorAt(i, this.hiddenColor)
        continue
      }
      const offset = i * 3
      const t = clamp((this.ringAge[i] ?? 0) / (this.ringLife[i] ?? 2), 0, 1)
      const fade = 1 - smooth01(0.35, 1, t)
      const scale = (this.ringScale[i] ?? 1) * (0.6 + 2.2 * smooth01(0, 1, t))
      this.scratchMatrix
        .makeScale(scale, 1, scale)
        .setPosition(
          this.ringPos[offset] ?? 0,
          this.ringPos[offset + 1] ?? 0,
          this.ringPos[offset + 2] ?? 0,
        )
      this.ringMesh.setMatrixAt(i, this.scratchMatrix)
      this.scratchColor.copy(this.baseRingColor).multiplyScalar(fade)
      this.ringMesh.setColorAt(i, this.scratchColor)
    }
    this.ringMesh.instanceMatrix.needsUpdate = true
    if (this.ringMesh.instanceColor !== null) this.ringMesh.instanceColor.needsUpdate = true
  }

  private syncDebris(): void {
    for (let i = 0; i < MAX_DEBRIS; i++) {
      if (this.debrisActive[i] === 0) {
        this.debrisMesh.setMatrixAt(i, this.hiddenMatrix)
        this.debrisMesh.setColorAt(i, this.hiddenColor)
        continue
      }
      const offset = i * 3
      const quatOffset = i * 4
      const t = clamp((this.debrisAge[i] ?? 0) / (this.debrisLife[i] ?? 1.2), 0, 1)
      const fade = 1 - smooth01(0.6, 1, t)
      this.scratchQuat.set(
        this.debrisQuat[quatOffset] ?? 0,
        this.debrisQuat[quatOffset + 1] ?? 0,
        this.debrisQuat[quatOffset + 2] ?? 0,
        this.debrisQuat[quatOffset + 3] ?? 1,
      )
      this.scratchScale.set(
        (this.debrisSize[offset] ?? 0.1) * fade,
        (this.debrisSize[offset + 1] ?? 0.1) * fade,
        (this.debrisSize[offset + 2] ?? 0.1) * fade,
      )
      this.scratchVec.set(
        this.debrisPos[offset] ?? 0,
        this.debrisPos[offset + 1] ?? 0,
        this.debrisPos[offset + 2] ?? 0,
      )
      this.scratchMatrix.compose(this.scratchVec, this.scratchQuat, this.scratchScale)
      this.debrisMesh.setMatrixAt(i, this.scratchMatrix)
      this.scratchColor.setRGB(
        this.debrisTint[offset] ?? 0.5,
        this.debrisTint[offset + 1] ?? 0.3,
        this.debrisTint[offset + 2] ?? 0.15,
      )
      this.debrisMesh.setColorAt(i, this.scratchColor)
    }
    this.debrisMesh.instanceMatrix.needsUpdate = true
    if (this.debrisMesh.instanceColor !== null) this.debrisMesh.instanceColor.needsUpdate = true
  }

  private syncAim(aim: CannonFxAimPreview | null, waveParams: WaveParams, elapsed: number): void {
    if (aim === null || !aim.visible) {
      this.bandMesh.visible = false
      this.arcBeadMesh.visible = false
      this.impactRingMesh.visible = false
      return
    }

    const palette = aim.awash ? AWAW : aim.locked ? LOCKED : aim.reloading ? RELOADING : READY
    const colorVector = this.bandColorVectors[palette] ?? this.bandColorVectors[READY]
    if (colorVector !== undefined) this.uBandColor.value.copy(colorVector)
    const color = this.bandColors[palette] ?? this.bandColors[READY]
    if (color !== undefined) {
      this.arcBeadMaterial.color.copy(color)
      this.impactRingMaterial.color.copy(color)
    }
    this.uPulse.value = elapsed

    // Direction and range: prefer the published aim, falling back to the landing point.
    let dirX = aim.dir.x
    let dirZ = aim.dir.z
    let length = Math.hypot(dirX, dirZ)
    if (length < 1e-4) {
      dirX = aim.landingPos.x - aim.origin.x
      dirZ = aim.landingPos.z - aim.origin.z
      length = Math.hypot(dirX, dirZ)
    }
    const landingDist = Math.hypot(aim.landingPos.x - aim.origin.x, aim.landingPos.z - aim.origin.z)
    const range = aim.rangeM > 0.5 ? aim.rangeM : landingDist
    if (length < 1e-4 || range < 0.5) {
      this.bandMesh.visible = false
      this.arcBeadMesh.visible = false
      this.impactRingMesh.visible = false
      return
    }
    dirX /= length
    dirZ /= length
    const perpX = -dirZ
    const perpZ = dirX
    // Visual Black-Flag-style broadside fan width: spans the 3-gun battery near the hull and widens
    // smoothly to a readable landing zone on the water, even on compact phone viewports.
    const halfWidthBase = Math.max(aim.bandHalfWidthM, 2.6 + range * 0.025)
    const wrapped = wrapTime(elapsed)
    const hasWaves = waveParams.length > 0

    for (let row = 0; row < BAND_ROWS; row++) {
      const t = row / (BAND_ROWS - 1)
      const centerX = aim.origin.x + dirX * range * t
      const centerZ = aim.origin.z + dirZ * range * t
      const halfWidth = halfWidthBase * (0.42 + 0.58 * t)
      const leftX = centerX - perpX * halfWidth
      const leftZ = centerZ - perpZ * halfWidth
      const rightX = centerX + perpX * halfWidth
      const rightZ = centerZ + perpZ * halfWidth

      let leftY = aim.origin.y
      let rightY = aim.origin.y
      if (hasWaves) {
        sampleFast(waveParams, leftX, leftZ, wrapped, this.waveSample)
        leftY = this.waveSample.height
        sampleFast(waveParams, rightX, rightZ, wrapped, this.waveSample)
        rightY = this.waveSample.height
      }
      const base = row * 2 * 3
      this.bandPositions[base] = leftX
      this.bandPositions[base + 1] = leftY + BAND_HEIGHT_ABOVE_WATER
      this.bandPositions[base + 2] = leftZ
      this.bandPositions[base + 3] = rightX
      this.bandPositions[base + 4] = rightY + BAND_HEIGHT_ABOVE_WATER
      this.bandPositions[base + 5] = rightZ
    }
    this.bandPosition.needsUpdate = true
    this.bandMesh.visible = true

    let landY = aim.landingPos.y
    if (hasWaves) {
      sampleFast(waveParams, aim.landingPos.x, aim.landingPos.z, wrapped, this.waveSample)
      landY = this.waveSample.height
    }
    const ringRadius = Math.max(2.4, halfWidthBase * 1.05) * (1 + 0.06 * Math.sin(elapsed * 6))
    this.impactRingMesh.position.set(
      aim.landingPos.x,
      landY + BAND_HEIGHT_ABOVE_WATER + 0.04,
      aim.landingPos.z,
    )
    this.impactRingMesh.scale.set(ringRadius, 1, ringRadius)
    this.impactRingMaterial.opacity = aim.locked ? 0.96 : 0.84
    this.impactRingMesh.visible = true

    this.syncArc(aim, color)
  }

  private syncArc(aim: CannonFxAimPreview, color: Color | undefined): void {
    if (color !== undefined) this.arcBeadMaterial.color.copy(color)
    const points = aim.arcPoints
    const count = Math.min(points.length, MAX_ARC_POINTS)
    if (count < 2) {
      this.arcBeadMesh.visible = false
      return
    }
    for (let i = 0; i < MAX_ARC_POINTS; i++) {
      if (i >= count) {
        this.arcBeadMesh.setMatrixAt(i, this.hiddenMatrix)
        continue
      }
      const point = points[i]
      if (point === undefined) {
        this.arcBeadMesh.setMatrixAt(i, this.hiddenMatrix)
        continue
      }
      const t = i / (count - 1)
      const scale = 0.7 + 0.9 * t
      this.scratchMatrix.makeScale(scale, scale, scale).setPosition(point.x, point.y, point.z)
      this.arcBeadMesh.setMatrixAt(i, this.scratchMatrix)
    }
    this.arcBeadMesh.instanceMatrix.needsUpdate = true
    this.arcBeadMesh.visible = true
  }

  private syncGhost(waveParams: WaveParams, elapsed: number): void {
    if (!this.ghostActive) {
      this.ghostMesh.visible = false
      return
    }
    const t = clamp(this.ghostAge / GHOST_LIFE, 0, 1)
    const fade = 1 - smooth01(0, 1, t)
    if (fade <= 0.002) {
      this.ghostMesh.visible = false
      return
    }
    const x = this.ghostPos[0] ?? 0
    const z = this.ghostPos[2] ?? 0
    let y = 0
    if (waveParams.length > 0) {
      sampleFast(waveParams, x, z, wrapTime(elapsed), this.waveSample)
      y = this.waveSample.height
    }
    const scale = 1.5 + 1.8 * t
    this.ghostMesh.position.set(x, y + GHOST_HEIGHT_ABOVE_WATER, z)
    this.ghostMesh.scale.set(scale, 1, scale)
    this.ghostMaterial.opacity = 0.55 * fade
    this.ghostMesh.visible = true
  }

  // --- Lifecycle ----------------------------------------------------------------------

  reset(): void {
    this.tracerActive.fill(0)
    this.tracerAge.fill(0)
    this.tracerLife.fill(0)
    this.tracerPos.fill(0)
    this.tracerDir.fill(0)
    this.tracerLength.fill(0)
    this.tracerCursor = 0

    this.flashActive.fill(0)
    this.flashAge.fill(0)
    this.flashPos.fill(0)
    this.flashScale.fill(0)
    this.flashSpin.fill(0)
    this.flashPosData.fill(0)
    this.flashData.fill(0)
    this.flashPosAttr.needsUpdate = true
    this.flashAttr.needsUpdate = true
    this.flashMesh.count = 0
    this.flashMesh.visible = false
    this.flashCursor = 0

    this.smokeActive.fill(0)
    this.smokeAge.fill(0)
    this.smokeLife.fill(0)
    this.smokePos.fill(0)
    this.smokeVel.fill(0)
    this.smokeStartSize.fill(0)
    this.smokeEndSize.fill(0)
    this.smokeAspect.fill(0)
    this.smokeSpin.fill(0)
    this.smokeRot.fill(0)
    this.smokeOpacity.fill(0)
    this.smokeWarmth.fill(0)
    this.smokeDark.fill(0)
    this.smokeSeed.fill(0)
    this.smokePosData.fill(0)
    this.smokePuffData.fill(0)
    this.smokeSeedData.fill(0)
    this.smokePosAttr.needsUpdate = true
    this.smokePuffAttr.needsUpdate = true
    this.smokeSeedAttr.needsUpdate = true
    this.smokeMesh.count = 0
    this.smokeMesh.visible = false
    this.smokeOrder.fill(0)
    this.smokeDepth.fill(0)
    this.smokeCursor = 0

    this.plumeActive.fill(0)
    this.plumeAge.fill(0)
    this.plumeLife.fill(0)
    this.plumePos.fill(0)
    this.plumeVel.fill(0)
    this.plumeScale.fill(0)
    this.plumeCursor = 0

    this.ringActive.fill(0)
    this.ringAge.fill(0)
    this.ringLife.fill(0)
    this.ringPos.fill(0)
    this.ringScale.fill(0)
    this.ringCursor = 0

    this.debrisActive.fill(0)
    this.debrisAge.fill(0)
    this.debrisLife.fill(0)
    this.debrisPos.fill(0)
    this.debrisVel.fill(0)
    this.debrisSize.fill(0)
    this.debrisQuat.fill(0)
    this.debrisSpin.fill(0)
    this.debrisTint.fill(0)
    this.debrisCursor = 0

    this.ghostActive = false
    this.ghostAge = 0
    this.ghostPos.fill(0)
    this.ghostMesh.visible = false
    this.ghostMaterial.opacity = 0.5

    this.bandMesh.visible = false
    this.arcBeadMesh.visible = false
    this.impactRingMesh.visible = false
    this.hideInstances(this.arcBeadMesh)
    this.uPulse.value = 0

    this.rngState = 0x9e3779b9

    this.hideInstances(this.ballMesh)
    this.hideInstances(this.tracerMesh)
    this.hideInstances(this.plumeMesh)
    this.hideInstances(this.ringMesh)
    this.hideInstances(this.debrisMesh)
  }

  private hideInstances(mesh: InstancedMesh): void {
    const hasColor = mesh.instanceColor !== null
    for (let i = 0; i < mesh.count; i++) {
      mesh.setMatrixAt(i, this.hiddenMatrix)
      if (hasColor) mesh.setColorAt(i, this.hiddenColor)
    }
    mesh.instanceMatrix.needsUpdate = true
    if (mesh.instanceColor !== null) mesh.instanceColor.needsUpdate = true
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.root.removeFromParent()
  }
}
