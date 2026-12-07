// Port of games/helm-lab/debug_gizmos.gd: 3D sailing debug gizmos, mirroring apex-lab's pooled
// line renderer. One `LineSegments` with pre-allocated position/colour buffers, drawn unshaded
// with no depth test, toggled with G. Nothing allocates after construction.
//
// Draws, all in world space:
//   1. per-probe buoyancy: hull point -> local water height, then the buoyancy force upward;
//   2. true and apparent wind arrows above the masthead;
//   3. the sail resultant force at its centre of effort, amber while braced aback;
//   4. the keel force at the deep, speed-blended centre of lateral resistance (CLR) plus a
//      cross/diamond pivot marker and a faint lever line back up to the sail CE;
//   5. rudder force;
//   6. port/starboard broadside gun lines that tilt with the hull's roll;
//   7. the anchor tether while the anchor is down, red/orange while it is dragging.
//
// Usage:
//   const gizmos = createHelmDebugGizmos(scene, scope)
//   gizmos.setVisible(true)
//   gizmos.update(hullWorldMatrix, config, sim.probes, sim.telemetry)

import type { ResourceScope } from '@lab/core'
import {
  BufferAttribute,
  BufferGeometry,
  DynamicDrawUsage,
  LineBasicNodeMaterial,
  LineSegments,
  type Matrix4,
  type Scene,
} from 'three/webgpu'
import type { ProbeState, ShipConfig, Telemetry } from './sim/types.ts'

export interface HelmDebugGizmos {
  setVisible(visible: boolean): void
  isVisible(): boolean
  update(
    hull: Matrix4,
    config: ShipConfig,
    probes: readonly ProbeState[],
    telemetry: Telemetry,
  ): void
}

/** Newtons per metre of drawn arrow for the hydrodynamic/aerodynamic force vectors. */
export const FORCE_SCALE = 1 / 1400
export const MIN_ARROW = 0.45
export const MAX_ARROW = 6
export const GUN_LINE_LENGTH = 18

const COLOR_SUBMERGED: readonly [number, number, number] = [0.35, 1.0, 0.45]
const COLOR_AIRBORNE: readonly [number, number, number] = [0.35, 0.62, 1.0]
const COLOR_BUOYANCY: readonly [number, number, number] = [0.25, 0.9, 1.0]
const COLOR_TRUE_WIND: readonly [number, number, number] = [0.45, 0.8, 1.0]
const COLOR_APPARENT_WIND: readonly [number, number, number] = [1.0, 1.0, 1.0]
const COLOR_SAIL_DRIVING: readonly [number, number, number] = [1.0, 0.82, 0.25]
const COLOR_SAIL_LUFFING: readonly [number, number, number] = [1.0, 0.28, 0.22]
const COLOR_SAIL_BACKED: readonly [number, number, number] = [1.0, 0.55, 0.08]
const COLOR_KEEL: readonly [number, number, number] = [0.25, 0.95, 0.55]
const COLOR_CLR: readonly [number, number, number] = [0.4, 0.88, 1.0]
const COLOR_CLR_LEVER: readonly [number, number, number] = [0.18, 0.4, 0.45]
const COLOR_RUDDER: readonly [number, number, number] = [1.0, 0.55, 0.15]
const COLOR_PORT_GUN: readonly [number, number, number] = [1.0, 0.42, 0.32]
const COLOR_STARBOARD_GUN: readonly [number, number, number] = [1.0, 0.74, 0.32]
const COLOR_ANCHOR: readonly [number, number, number] = [1.0, 0.68, 0.2]
const COLOR_ANCHOR_DRAGGING: readonly [number, number, number] = [1.0, 0.16, 0.1]

/**
 * 8 probes x 7 + 2 wind arrows x 3 + forces (sail 6, CLR 7, lever 1, keel 3, rudder 3) +
 * gun lines 6 + anchor 4 = 92 segments today. 160 leaves headroom without reallocating.
 */
const MAX_SEGMENTS = 160
const MAX_VERTICES = MAX_SEGMENTS * 2

export function createHelmDebugGizmos(scene: Scene, scope: ResourceScope): HelmDebugGizmos {
  const positions = new Float32Array(MAX_VERTICES * 3)
  const colors = new Float32Array(MAX_VERTICES * 3)

  const geometry = scope.track(new BufferGeometry())
  const positionAttr = new BufferAttribute(positions, 3)
  const colorAttr = new BufferAttribute(colors, 3)
  positionAttr.setUsage(DynamicDrawUsage)
  colorAttr.setUsage(DynamicDrawUsage)
  geometry.setAttribute('position', positionAttr)
  geometry.setAttribute('color', colorAttr)
  geometry.setDrawRange(0, 0)

  const material = scope.trackMaterial(
    new LineBasicNodeMaterial({
      vertexColors: true,
      depthTest: false,
      transparent: true,
      opacity: 0.92,
    }),
  )

  const lines = new LineSegments(geometry, material)
  lines.frustumCulled = false
  lines.renderOrder = 20
  lines.visible = false
  scene.add(lines)

  let cursor = 0

  // Hull matrix elements, refreshed once per update. Kept as scalars so the world helpers below
  // are allocation-free; `?? 0` covers Three's sparse element typing under noUncheckedIndexedAccess.
  let h00 = 1
  let h01 = 0
  let h02 = 0
  let h03 = 0
  let h10 = 0
  let h11 = 1
  let h12 = 0
  let h13 = 0
  let h20 = 0
  let h21 = 0
  let h22 = 1
  let h23 = 0

  const worldX = (x: number, y: number, z: number): number => h00 * x + h01 * y + h02 * z + h03
  const worldY = (x: number, y: number, z: number): number => h10 * x + h11 * y + h12 * z + h13
  const worldZ = (x: number, y: number, z: number): number => h20 * x + h21 * y + h22 * z + h23

  const writeSeg = (
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    color: readonly [number, number, number],
  ): void => {
    if (cursor + 2 > MAX_VERTICES) return
    const offset = cursor * 3
    positions[offset] = ax
    positions[offset + 1] = ay
    positions[offset + 2] = az
    positions[offset + 3] = bx
    positions[offset + 4] = by
    positions[offset + 5] = bz

    colors[offset] = color[0]
    colors[offset + 1] = color[1]
    colors[offset + 2] = color[2]
    colors[offset + 3] = color[0]
    colors[offset + 4] = color[1]
    colors[offset + 5] = color[2]
    cursor += 2
  }

  const writeCross = (
    cx: number,
    cy: number,
    cz: number,
    size: number,
    color: readonly [number, number, number],
  ): void => {
    writeSeg(cx - size, cy, cz, cx + size, cy, cz, color)
    writeSeg(cx, cy - size, cz, cx, cy + size, cz, color)
    writeSeg(cx, cy, cz - size, cx, cy, cz + size, color)
  }

  const writeArrow = (
    fromX: number,
    fromY: number,
    fromZ: number,
    toX: number,
    toY: number,
    toZ: number,
    color: readonly [number, number, number],
  ): void => {
    const dx = toX - fromX
    const dy = toY - fromY
    const dz = toZ - fromZ
    const length = Math.hypot(dx, dy, dz)
    if (length < 0.02) return
    writeSeg(fromX, fromY, fromZ, toX, toY, toZ, color)

    const dirX = dx / length
    const dirY = dy / length
    const dirZ = dz / length
    const head = Math.min(Math.max(length * 0.22, 0.18), 0.7)

    // side = dir x UP; fall back to dir x RIGHT when the arrow is vertical.
    let sideX = -dirZ
    let sideY = 0
    let sideZ = dirX
    if (sideX * sideX + sideZ * sideZ < 1e-4) {
      sideX = 0
      sideY = dirZ
      sideZ = -dirY
    }
    const sideLength = Math.hypot(sideX, sideY, sideZ)
    if (sideLength > 1e-6) {
      sideX /= sideLength
      sideY /= sideLength
      sideZ /= sideLength
    } else {
      sideX = 1
      sideY = 0
      sideZ = 0
    }

    const baseX = toX - dirX * head
    const baseY = toY - dirY * head
    const baseZ = toZ - dirZ * head
    const halfWidth = head * 0.5
    writeSeg(
      toX,
      toY,
      toZ,
      baseX + sideX * halfWidth,
      baseY + sideY * halfWidth,
      baseZ + sideZ * halfWidth,
      color,
    )
    writeSeg(
      toX,
      toY,
      toZ,
      baseX - sideX * halfWidth,
      baseY - sideY * halfWidth,
      baseZ - sideZ * halfWidth,
      color,
    )
  }

  /** Force vector -> drawn length; zero/small forces are skipped by the callers. */
  const writeForceArrow = (
    originX: number,
    originY: number,
    originZ: number,
    forceX: number,
    forceY: number,
    forceZ: number,
    color: readonly [number, number, number],
  ): void => {
    const magnitude = Math.hypot(forceX, forceY, forceZ)
    if (magnitude <= 0.0001) return
    const length = Math.min(Math.max(magnitude * FORCE_SCALE, MIN_ARROW), MAX_ARROW)
    const scale = length / magnitude
    writeArrow(
      originX,
      originY,
      originZ,
      originX + forceX * scale,
      originY + forceY * scale,
      originZ + forceZ * scale,
      color,
    )
  }

  /** CLR pivot: a small cross plus a horizontal diamond, distinct from the sail CE cross. */
  const writeClrMarker = (cx: number, cy: number, cz: number): void => {
    writeCross(cx, cy, cz, 0.26, COLOR_CLR)
    const fx = cx
    const fy = cy
    const fz = cz - 0.35
    const sx = cx + 0.35
    const sz = cz
    const ax = cx
    const az = cz + 0.35
    const px = cx - 0.35
    writeSeg(fx, fy, fz, sx, fy, sz, COLOR_CLR)
    writeSeg(sx, fy, sz, ax, fy, az, COLOR_CLR)
    writeSeg(ax, fy, az, px, fy, fz, COLOR_CLR)
    writeSeg(px, fy, fz, fx, fy, fz, COLOR_CLR)
  }

  const drawProbes = (probes: readonly ProbeState[]): void => {
    const count = Math.min(probes.length, 8)
    for (let i = 0; i < count; i++) {
      const probe = probes[i]
      if (probe === undefined) continue
      const point = probe.worldPos
      const waterY = probe.waterHeight
      const submerged = probe.submergedDepth > 0
      const color = submerged ? COLOR_SUBMERGED : COLOR_AIRBORNE

      writeSeg(point.x, point.y, point.z, point.x, waterY, point.z, color)
      writeCross(point.x, waterY, point.z, 0.16, color)

      const force = probe.force
      if (force.x * force.x + force.y * force.y + force.z * force.z > 1) {
        writeForceArrow(point.x, point.y, point.z, force.x, force.y, force.z, COLOR_BUOYANCY)
      }
    }
  }

  const drawWind = (config: ShipConfig, telemetry: Telemetry): void => {
    const mastZ = mainMastZ(config)
    const mastX = worldX(0, config.hull_length * 1.05, mastZ)
    const mastY = worldY(0, config.hull_length * 1.05, mastZ)
    const mastTopZ = worldZ(0, config.hull_length * 1.05, mastZ)

    const trueWind = telemetry.trueWindTo
    const trueLengthSq = trueWind.x * trueWind.x + trueWind.z * trueWind.z
    if (trueLengthSq > 1e-6) {
      const inverse = 1 / Math.sqrt(trueLengthSq)
      const dirX = trueWind.x * inverse
      const dirZ = trueWind.z * inverse
      const length = clampNumber(1.2 + telemetry.trueWindSpeedKnots * 0.16, 1.2, 5.5)
      writeArrow(
        mastX,
        mastY,
        mastTopZ,
        mastX + dirX * length,
        mastY,
        mastTopZ + dirZ * length,
        COLOR_TRUE_WIND,
      )
    }

    const apparent = telemetry.apparentWindTo
    const apparentLengthSq = apparent.x * apparent.x + apparent.z * apparent.z
    if (apparentLengthSq > 1e-6) {
      const inverse = 1 / Math.sqrt(apparentLengthSq)
      const dirX = apparent.x * inverse
      const dirZ = apparent.z * inverse
      const length = clampNumber(1.0 + telemetry.apparentWindSpeedKnots * 0.14, 1.0, 5.0)
      const startY = mastY + 0.55
      writeArrow(
        mastX,
        startY,
        mastTopZ,
        mastX + dirX * length,
        startY,
        mastTopZ + dirZ * length,
        COLOR_APPARENT_WIND,
      )
    }
  }

  const drawForces = (config: ShipConfig, telemetry: Telemetry): void => {
    const ce = telemetry.sailCeWorld
    let ceX = ce.x
    let ceY = ce.y
    let ceZ = ce.z
    if (ceX * ceX + ceY * ceY + ceZ * ceZ < 0.01) {
      const lx = 0
      const ly = config.sail_ce_height
      const lz = config.sail_ce_z
      ceX = worldX(lx, ly, lz)
      ceY = worldY(lx, ly, lz)
      ceZ = worldZ(lx, ly, lz)
    }

    const driving = telemetry.sailEfficiency > 0.55 && telemetry.sailLuff < 0.5
    let sailColor = driving ? COLOR_SAIL_DRIVING : COLOR_SAIL_LUFFING
    if (telemetry.sailBacked) sailColor = COLOR_SAIL_BACKED
    const sailForce = telemetry.sailForceWorld
    if (sailForce.x * sailForce.x + sailForce.y * sailForce.y + sailForce.z * sailForce.z > 1) {
      writeForceArrow(ceX, ceY, ceZ, sailForce.x, sailForce.y, sailForce.z, sailColor)
      writeCross(ceX, ceY, ceZ, 0.22, sailColor)
    }

    const clr = telemetry.clrWorld
    let clrX = clr.x
    let clrY = clr.y
    let clrZ = clr.z
    const hasClr = clrX * clrX + clrY * clrY + clrZ * clrZ > 0.01
    if (hasClr) {
      writeClrMarker(clrX, clrY, clrZ)
      const leverX = clrX - ceX
      const leverY = clrY - ceY
      const leverZ = clrZ - ceZ
      if (leverX * leverX + leverY * leverY + leverZ * leverZ > 0.25) {
        writeSeg(ceX, ceY, ceZ, clrX, clrY, clrZ, COLOR_CLR_LEVER)
      }
    } else {
      const lx = 0
      const ly = -config.hull_draft * 0.8
      const lz = 0
      clrX = worldX(lx, ly, lz)
      clrY = worldY(lx, ly, lz)
      clrZ = worldZ(lx, ly, lz)
    }
    const keelForce = telemetry.keelForceWorld
    if (keelForce.x * keelForce.x + keelForce.y * keelForce.y + keelForce.z * keelForce.z > 1) {
      writeForceArrow(clrX, clrY, clrZ, keelForce.x, keelForce.y, keelForce.z, COLOR_KEEL)
    }

    const rudder = telemetry.rudderWorld
    let rudderX = rudder.x
    let rudderY = rudder.y
    let rudderZ = rudder.z
    if (rudderX * rudderX + rudderY * rudderY + rudderZ * rudderZ < 0.01) {
      const lx = 0
      const ly = -0.2
      const lz = config.hull_length * 0.52
      rudderX = worldX(lx, ly, lz)
      rudderY = worldY(lx, ly, lz)
      rudderZ = worldZ(lx, ly, lz)
    }
    const rudderForce = telemetry.rudderForceWorld
    if (
      rudderForce.x * rudderForce.x +
        rudderForce.y * rudderForce.y +
        rudderForce.z * rudderForce.z >
      1
    ) {
      writeForceArrow(
        rudderX,
        rudderY,
        rudderZ,
        rudderForce.x,
        rudderForce.y,
        rudderForce.z,
        COLOR_RUDDER,
      )
    }

    // The hull's own X and Y axes, so the gun lines rise and fall with the roll.
    let beamX = h00
    let beamY = h10
    let beamZ = h20
    const beamLength = Math.hypot(beamX, beamY, beamZ)
    if (beamLength > 1e-6) {
      beamX /= beamLength
      beamY /= beamLength
      beamZ /= beamLength
    }
    let upX = h01
    let upY = h11
    let upZ = h21
    const upLength = Math.hypot(upX, upY, upZ)
    if (upLength > 1e-6) {
      upX /= upLength
      upY /= upLength
      upZ /= upLength
    }
    drawGunLines(config, beamX, beamY, beamZ, upX, upY, upZ)
  }

  const drawGunLines = (
    config: ShipConfig,
    beamX: number,
    beamY: number,
    beamZ: number,
    upX: number,
    upY: number,
    upZ: number,
  ): void => {
    const deck = Math.max(0.55, config.hull_draft * 0.72)
    const midX = worldX(0, deck + 0.2, 0)
    const midY = worldY(0, deck + 0.2, 0)
    const midZ = worldZ(0, deck + 0.2, 0)

    writeSeg(
      midX,
      midY,
      midZ,
      midX - beamX * GUN_LINE_LENGTH,
      midY - beamY * GUN_LINE_LENGTH,
      midZ - beamZ * GUN_LINE_LENGTH,
      COLOR_PORT_GUN,
    )
    writeSeg(
      midX,
      midY,
      midZ,
      midX + beamX * GUN_LINE_LENGTH,
      midY + beamY * GUN_LINE_LENGTH,
      midZ + beamZ * GUN_LINE_LENGTH,
      COLOR_STARBOARD_GUN,
    )

    for (const sign of [-1, 1] as const) {
      const color = sign < 0 ? COLOR_PORT_GUN : COLOR_STARBOARD_GUN
      const endX = midX + beamX * (sign * GUN_LINE_LENGTH)
      const endY = midY + beamY * (sign * GUN_LINE_LENGTH)
      const endZ = midZ + beamZ * (sign * GUN_LINE_LENGTH)
      writeSeg(endX, endY, endZ, endX + upX * 0.8, endY + upY * 0.8, endZ + upZ * 0.8, color)

      const rangeX = midX + beamX * (sign * GUN_LINE_LENGTH * 0.55)
      const rangeY = midY + beamY * (sign * GUN_LINE_LENGTH * 0.55)
      const rangeZ = midZ + beamZ * (sign * GUN_LINE_LENGTH * 0.55)
      writeSeg(
        rangeX,
        rangeY,
        rangeZ,
        rangeX + upX * 0.35,
        rangeY + upY * 0.35,
        rangeZ + upZ * 0.35,
        color,
      )
    }
  }

  const drawAnchor = (config: ShipConfig, telemetry: Telemetry): void => {
    if (!telemetry.anchorDown) return
    const deck = Math.max(0.55, config.hull_draft * 0.72)
    const hawseX = worldX(0, deck + 0.1, -config.hull_length * 0.46)
    const hawseY = worldY(0, deck + 0.1, -config.hull_length * 0.46)
    const hawseZ = worldZ(0, deck + 0.1, -config.hull_length * 0.46)
    const anchor = telemetry.anchorWorldPos
    const color = telemetry.anchorDragging ? COLOR_ANCHOR_DRAGGING : COLOR_ANCHOR
    writeSeg(hawseX, hawseY, hawseZ, anchor.x, anchor.y, anchor.z, color)
    writeCross(anchor.x, anchor.y, anchor.z, 0.4, color)
  }

  return {
    setVisible(visible) {
      lines.visible = visible
    },
    isVisible: () => lines.visible,
    update(hull, config, probes, telemetry) {
      if (!lines.visible) return

      const e = hull.elements
      h00 = e[0] ?? 0
      h01 = e[4] ?? 0
      h02 = e[8] ?? 0
      h03 = e[12] ?? 0
      h10 = e[1] ?? 0
      h11 = e[5] ?? 0
      h12 = e[9] ?? 0
      h13 = e[13] ?? 0
      h20 = e[2] ?? 0
      h21 = e[6] ?? 0
      h22 = e[10] ?? 0
      h23 = e[14] ?? 0

      cursor = 0
      drawProbes(probes)
      drawWind(config, telemetry)
      drawForces(config, telemetry)
      drawAnchor(config, telemetry)

      geometry.setDrawRange(0, cursor)
      positionAttr.needsUpdate = true
      colorAttr.needsUpdate = true
    },
  }
}

/** Compatibility alias, matching apex-lab's `createDebugGizmos` name. */
export const createDebugGizmos = createHelmDebugGizmos

/** Compatibility alias for callers that use the shorter type name. */
export type DebugGizmos = HelmDebugGizmos

/** Mast step used by the wind arrows, identical to `debug_gizmos.gd::_main_mast_z`. */
function mainMastZ(config: ShipConfig): number {
  const length = config.hull_length
  if (config.mast_count <= 1) return -length * 0.05
  if (config.mast_count === 2) return length * 0.1
  return 0
}

function clampNumber(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max)
}
