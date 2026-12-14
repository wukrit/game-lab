// Port of games/helm-lab/sweep_oars.gd: the auxiliary sweep-oar bank.
//
// One shared tapered shaft + painted blade `BufferGeometry` whose origin is the rowlock
// and whose loom runs outboard along local +X. Two `InstancedMesh` banks (port and starboard)
// cover 10, 12 or 16 oars with two draw calls; both are hidden outright while stowed (the static
// oar-port rings stay visible), so normal sailing and every benchmark pay no GPU cost. `advance()` is called once per simulation tick and
// only reads telemetry, never rendered frames or wall-clock time, so pause and bridge stepping
// stay deterministic. No matrix, quaternion or vector is allocated after construction.
//
// Ship-local pivots, ring seating and plan-view yaw come from `ship-layout.ts::oarStations`,
// which scans the authored hull so the oar ports always sit on the visible planking.
//
// Usage:
//   const oars = createSweepOars(scope)
//   shipRoot.add(oars.group)
//   oars.build(config, deckY(config), hullVertices, portRingGeometry)
//   oars.advance(sim.telemetry, config, tickDt)

import type { ResourceScope } from '@lab/core'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import {
  type BufferGeometry,
  DynamicDrawUsage,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardNodeMaterial,
  Quaternion,
  Vector3,
} from 'three/webgpu'
import { copyScenery } from '../assets/model-assets.ts'
import { type OarStation, oarStations } from '../assets/ship-layout.ts'
import { clamp, lerp, moveToward } from '../sim/math.ts'
import { MS_TO_KNOTS, type ShipConfig, type Telemetry } from '../sim/types.ts'

export const OAR_PORT_COLOR = '#23282b'

/** Blend units per second: shipped to full stroke in ~0.38 s, and back again just as briskly. */
export const DEPLOY_RATE = 2.6
/** Below this blend the bank reads as stowed and the oar bank group is hidden outright. */
export const STOWED_EPSILON = 0.005

/** Fraction of the stroke cycle spent with the blades in the water. */
const DRIVE_END = 0.48
const STROKE_YAW_HARD = 0.62
const STROKE_YAW_STEADY = 0.46
const STROKE_YAW_WINDED = 0.32

/** Shipped pose: oars lie aft along the bulwark, blades just clear of the water. */
const STOWED_YAW = -1.32
const STOWED_DIP = -0.08
const FEATHER_SWING = Math.PI * 0.44
const STOW_INBOARD = 0.22

const BLADE_DIP_DEPTH = 0.26
const LOW_SPEED_MARGIN = 0.8
const PIVOT_HELM_MIN = 0.25

/** Authored oar-port flange is trimmed to 0.238 m across so its top arc clears the sheer. */
export const OARPORT_RING_SCALE = 0.7
/** Seat the flange a token amount inside the true outer flank. */
export const OARPORT_RECESS = 0.005

const AXIS_UP = new Vector3(0, 1, 0)
const AXIS_BACK = new Vector3(0, 0, 1)
const AXIS_RIGHT = new Vector3(1, 0, 0)
const ONE_SCALE = new Vector3(1, 1, 1)

// The Baku template has a four-metre reach from the pivot. Leave the inboard
// handle fixed when tuning the length, just as the rowlock stays on the hull.
export function buildOarGeometry(oarLength: number): BufferGeometry {
  const geometry = copyScenery('sweep')
  const position = geometry.getAttribute('position')
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i)
    if (x > 0) position.setX(i, (x * oarLength) / 4)
  }
  geometry.computeVertexNormals()
  geometry.computeBoundingSphere()
  return geometry
}

/**
 * Bake the authored oar-port flange (fittings.glb `oarport_*`) into one ship-space geometry,
 * seated on the true outer flank at each rowlock station and yawed to the plan-view hull slope.
 * The stations never move, so there is nothing to instance. Returns null for an empty bank.
 */
export function bakeOarPortRings(
  ringGeometry: BufferGeometry,
  stations: readonly OarStation[],
  ringScale = OARPORT_RING_SCALE,
  recess = OARPORT_RECESS,
): BufferGeometry | null {
  const geometries: BufferGeometry[] = []
  const quaternion = new Quaternion()
  const position = new Vector3()
  const scale = new Vector3(ringScale, ringScale, ringScale)
  const matrix = new Matrix4()

  for (const station of stations) {
    const flank = station.flankX > 0 ? station.flankX : Math.abs(station.pivot.x)
    position.set(station.side * Math.max(flank - recess, 0), station.pivot.y, station.pivot.z)
    quaternion.setFromAxisAngle(AXIS_UP, station.ringYaw)
    matrix.compose(position, quaternion, scale)
    const clone = ringGeometry.clone()
    clone.applyMatrix4(matrix)
    geometries.push(clone)
  }
  if (geometries.length === 0) return null

  const merged = mergeGeometries(geometries, false)
  for (const geometry of geometries) geometry.dispose()
  return merged
}

export interface HelmSweepOars {
  /** Ship-local group: add it to the ship root. Hidden until the crew rows. */
  readonly group: Group
  build(
    config: ShipConfig,
    deckY: number,
    hullVertices?: ArrayLike<number> | null,
    portRingGeometry?: BufferGeometry | null,
  ): void
  advance(telemetry: Telemetry, config: ShipConfig, tickDt: number): void
  getDeploy(): number
  getOarCount(): number
  isOarsVisible(): boolean
  getPivotPositions(): readonly Vector3[]
  getRowlockTransforms(): readonly Matrix4[]
  dispose(): void
}

export type SweepOars = HelmSweepOars

export function createSweepOars(scope: ResourceScope): HelmSweepOars {
  const group = new Group()
  group.name = 'SweepOars'
  const banks = new Group()
  banks.name = 'OarBanks'
  banks.visible = false
  group.add(banks)

  const oarMaterial = scope.trackMaterial(
    new MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.82, metalness: 0.04 }),
  )
  const portMaterial = scope.trackMaterial(
    new MeshStandardNodeMaterial({ color: OAR_PORT_COLOR, roughness: 0.55, metalness: 0.35 }),
  )

  let oarGeometry: BufferGeometry | null = null
  let starboardMesh: InstancedMesh | null = null
  let portMesh: InstancedMesh | null = null
  let ringMesh: Mesh | null = null
  let bakedRings: BufferGeometry | null = null

  let stations: OarStation[] = []
  let starboardStations: OarStation[] = []
  let portStations: OarStation[] = []
  let pivots: Vector3[] = []
  let rowlockTransforms: Matrix4[] = []
  let oarLength = 4
  let dipWater = 0.35
  let deploy = 0
  let lastEffort = 0
  let lastWinded = false

  const matrix = new Matrix4()
  const pivotScratch = new Vector3()
  const quaternion = new Quaternion()
  const yawQuaternion = new Quaternion()
  const dipQuaternion = new Quaternion()
  const featherQuaternion = new Quaternion()

  const createBank = (bankStations: readonly OarStation[], name: string): InstancedMesh | null => {
    if (oarGeometry === null || bankStations.length === 0) return null
    const mesh = new InstancedMesh(oarGeometry, oarMaterial, bankStations.length)
    mesh.name = name
    mesh.instanceMatrix.setUsage(DynamicDrawUsage)
    mesh.frustumCulled = false
    mesh.castShadow = false
    mesh.receiveShadow = false
    for (let index = 0; index < bankStations.length; index++) {
      const station = bankStations[index]
      if (station === undefined) continue
      matrix.makeTranslation(station.pivot.x, station.pivot.y, station.pivot.z)
      mesh.setMatrixAt(index, matrix)
    }
    mesh.instanceMatrix.needsUpdate = true
    banks.add(mesh)
    return mesh
  }

  const disposeBankResources = (): void => {
    if (starboardMesh !== null) banks.remove(starboardMesh)
    if (portMesh !== null) banks.remove(portMesh)
    if (ringMesh !== null) group.remove(ringMesh)
    starboardMesh = null
    portMesh = null
    ringMesh = null
    if (oarGeometry !== null) {
      oarGeometry.dispose()
      oarGeometry = null
    }
    if (bakedRings !== null) {
      bakedRings.dispose()
      bakedRings = null
    }
  }

  /** Pose one oar from telemetry; called with pre-set scratch objects and no allocation. */
  const poseOar = (
    mesh: InstancedMesh,
    index: number,
    station: OarStation,
    phase: number,
    eased: number,
    amplitude: number,
    pivotStarboard: boolean,
    pivotPort: boolean,
  ): void => {
    const side = station.side
    const p = (((phase + station.stagger) % 1) + 1) % 1
    let strokeYaw = 0
    let dip = dipWater
    let feather = 0
    if (p < DRIVE_END) {
      const u = p / DRIVE_END
      const s = u * u * (3 - 2 * u)
      strokeYaw = lerp(amplitude, -amplitude, s)
      dip = dipWater + 0.05 * Math.sin(Math.PI * u)
    } else {
      const u = (p - DRIVE_END) / (1 - DRIVE_END)
      const s = u * u * (3 - 2 * u)
      strokeYaw = lerp(-amplitude, amplitude, s)
      dip = dipWater - 0.25 * Math.sin(Math.PI * u)
      feather = FEATHER_SWING * Math.sin(Math.PI * u)
    }

    const direction = (side > 0 && pivotStarboard) || (side < 0 && pivotPort) ? -1 : 1
    strokeYaw *= direction

    const sweepYaw = lerp(STOWED_YAW, strokeYaw, eased)
    const dipAngle = lerp(STOWED_DIP, dip, eased)
    const featherAngle = feather * eased
    // Port reuses the starboard mesh yawed 180 degrees; every factor is a pure rotation, so the
    // composed basis keeps determinant +1 and no bank can render inside-out.
    const hullYaw = side > 0 ? sweepYaw : Math.PI - sweepYaw

    yawQuaternion.setFromAxisAngle(AXIS_UP, hullYaw)
    dipQuaternion.setFromAxisAngle(AXIS_BACK, -dipAngle)
    featherQuaternion.setFromAxisAngle(AXIS_RIGHT, featherAngle)
    quaternion.copy(yawQuaternion).multiply(dipQuaternion).multiply(featherQuaternion)

    pivotScratch.set(
      station.pivot.x - side * (1 - eased) * STOW_INBOARD,
      station.pivot.y,
      station.pivot.z,
    )
    matrix.compose(pivotScratch, quaternion, ONE_SCALE)
    mesh.setMatrixAt(index, matrix)
  }

  return {
    group,

    build(config, deckY, hullVertices = null, portRingGeometry = null) {
      disposeBankResources()
      deploy = 0
      lastEffort = 0
      lastWinded = false

      stations = oarStations(config, hullVertices)
      pivots = stations.map((station) => station.pivot)
      starboardStations = stations.filter((station) => station.side > 0)
      portStations = stations.filter((station) => station.side < 0)
      if (stations.length === 0) {
        banks.visible = false
        return
      }

      const first = stations[0]
      oarLength = first?.oarLength ?? 4
      const rowlockY = first?.pivot.y ?? deckY + 0.1
      // Rowlock height above the local waterline plus the blade bite, inverted for a clean dip.
      dipWater = Math.asin(clamp((rowlockY + BLADE_DIP_DEPTH) / oarLength, 0.16, 0.65))

      oarGeometry = buildOarGeometry(oarLength)
      starboardMesh = createBank(starboardStations, 'OarBankStarboard')
      portMesh = createBank(portStations, 'OarBankPort')

      if (portRingGeometry !== null) {
        bakedRings = bakeOarPortRings(portRingGeometry, stations)
        if (bakedRings !== null) {
          ringMesh = new Mesh(bakedRings, portMaterial)
          ringMesh.name = 'OarPorts'
          ringMesh.castShadow = false
          ringMesh.receiveShadow = false
          group.add(ringMesh)
        }
      }

      // Static rowlock transforms, recorded at build time for the layout contract checks. MultiMesh
      // instance reads round-trip as identity in headless builds, so tests read these values.
      const ringQuaternion = new Quaternion()
      rowlockTransforms = stations.map((station) => {
        const flank = station.flankX > 0 ? station.flankX : Math.abs(station.pivot.x)
        ringQuaternion.setFromAxisAngle(AXIS_UP, station.ringYaw)
        return new Matrix4().compose(
          new Vector3(
            station.side * Math.max(flank - OARPORT_RECESS, 0),
            station.pivot.y,
            station.pivot.z,
          ),
          ringQuaternion,
          ONE_SCALE,
        )
      })

      banks.visible = false
    },

    advance(telemetry, config, tickDt) {
      if (stations.length === 0) return

      const targetDeploy = telemetry.rowEffort > 0 ? 1 : 0
      deploy = moveToward(deploy, targetDeploy, DEPLOY_RATE * Math.max(tickDt, 0))
      if (deploy <= STOWED_EPSILON) {
        banks.visible = false
        return
      }
      banks.visible = true

      // Keep the last pulling cadence while the oars ship, so stowing blends from a live stroke
      // instead of snapping the blades to rest.
      let effort = telemetry.rowEffort
      if (effort > 0) {
        lastEffort = effort
        lastWinded = telemetry.rowWinded
      } else {
        effort = lastEffort
      }
      let amplitude = STROKE_YAW_STEADY
      if (effort === 2) amplitude = STROKE_YAW_HARD
      if (lastWinded) amplitude = STROKE_YAW_WINDED

      // Low-speed asymmetric pivot: with the helm hard over, the inside bank backs water while the
      // outside bank pulls, which visibly spins the ship out of irons.
      const rudderMax = Math.max((config.rudder_max_deg * Math.PI) / 180, 0.1)
      const helmNorm = clamp(telemetry.rudderAngleRad / rudderMax, -1, 1)
      const speedScale = Math.max(config.travel_speed_scale, 0.25)
      const stwNautical = telemetry.stwKnots / MS_TO_KNOTS / speedScale
      const lowSpeed = stwNautical < config.row_pivot_speed_ms + LOW_SPEED_MARGIN
      const pivotStarboard = telemetry.rowEffort > 0 && lowSpeed && helmNorm > PIVOT_HELM_MIN
      const pivotPort = telemetry.rowEffort > 0 && lowSpeed && helmNorm < -PIVOT_HELM_MIN

      const eased = deploy * deploy * (3 - 2 * deploy)
      const phase = telemetry.rowStrokePhase

      if (starboardMesh !== null) {
        for (let index = 0; index < starboardStations.length; index++) {
          const station = starboardStations[index]
          if (station === undefined) continue
          poseOar(starboardMesh, index, station, phase, eased, amplitude, pivotStarboard, pivotPort)
        }
        starboardMesh.instanceMatrix.needsUpdate = true
      }
      if (portMesh !== null) {
        for (let index = 0; index < portStations.length; index++) {
          const station = portStations[index]
          if (station === undefined) continue
          poseOar(portMesh, index, station, phase, eased, amplitude, pivotStarboard, pivotPort)
        }
        portMesh.instanceMatrix.needsUpdate = true
      }
    },

    getDeploy: () => deploy,
    getOarCount: () => stations.length,
    isOarsVisible: () => banks.visible,
    getPivotPositions: () => pivots,
    getRowlockTransforms: () => rowlockTransforms,

    dispose() {
      disposeBankResources()
      stations = []
      starboardStations = []
      portStations = []
      pivots = []
      rowlockTransforms = []
      group.removeFromParent()
    },
  }
}
