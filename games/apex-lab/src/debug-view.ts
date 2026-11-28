import type { ResourceScope } from '@lab/core'
import {
  BufferAttribute,
  BufferGeometry,
  LineBasicNodeMaterial,
  LineSegments,
  type Scene,
} from 'three/webgpu'
import type { VehicleSnapshot } from './sim/types.ts'

export interface DebugGizmos {
  setVisible(visible: boolean): void
  isVisible(): boolean
  update(snapshot: VehicleSnapshot): void
}

const SEGMENTS_PER_WHEEL = 3 // 1: suspension ray, 2: normal load Fz, 3: lateral/long tire force
const TOTAL_VERTICES = 4 * SEGMENTS_PER_WHEEL * 2

/**
 * Zero-allocation pooled 3D gizmos showing per-wheel suspension travel,
 * vertical normal load Fz (cyan), and horizontal tire force vector (orange/magenta).
 */
export function createDebugGizmos(scene: Scene, scope: ResourceScope): DebugGizmos {
  const positions = new Float32Array(TOTAL_VERTICES * 3)
  const colors = new Float32Array(TOTAL_VERTICES * 3)

  const geo = scope.track(new BufferGeometry())
  const posAttr = new BufferAttribute(positions, 3)
  const colAttr = new BufferAttribute(colors, 3)
  geo.setAttribute('position', posAttr)
  geo.setAttribute('color', colAttr)

  const mat = scope.trackMaterial(
    new LineBasicNodeMaterial({
      vertexColors: true,
      depthTest: false,
      transparent: true,
      opacity: 0.92,
    }),
  )

  const lines = new LineSegments(geo, mat)
  lines.frustumCulled = false
  lines.renderOrder = 20
  lines.visible = false
  scene.add(lines)

  let cursor = 0
  const writeSeg = (
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    r: number,
    g: number,
    b: number,
  ) => {
    const pIdx = cursor * 3
    positions[pIdx] = ax
    positions[pIdx + 1] = ay
    positions[pIdx + 2] = az
    positions[pIdx + 3] = bx
    positions[pIdx + 4] = by
    positions[pIdx + 5] = bz

    colors[pIdx] = r
    colors[pIdx + 1] = g
    colors[pIdx + 2] = b
    colors[pIdx + 3] = r
    colors[pIdx + 4] = g
    colors[pIdx + 5] = b
    cursor += 2
  }

  return {
    setVisible(visible) {
      lines.visible = visible
    },
    isVisible: () => lines.visible,
    update(snapshot) {
      if (!lines.visible) return
      cursor = 0
      const forceScale = 1 / 4500

      for (const w of snapshot.wheels) {
        const hp = w.worldHardpoint
        const cp = w.worldContactPoint

        // 1. Suspension ray: green (relaxed) -> amber -> red (near bump stop)
        const r = Math.min(1, w.compressionRatio * 1.6)
        const g = w.grounded ? Math.max(0.15, 1 - w.compressionRatio) : 0.4
        const b = w.grounded ? 0.25 : 0.9
        writeSeg(hp.x, hp.y, hp.z, cp.x, cp.y, cp.z, r, g, b)

        // 2. Normal load vector Fz (cyan)
        const fzLen = w.normalForce * forceScale
        writeSeg(
          cp.x,
          cp.y,
          cp.z,
          cp.x + w.worldContactNormal.x * fzLen,
          cp.y + w.worldContactNormal.y * fzLen,
          cp.z + w.worldContactNormal.z * fzLen,
          0.25,
          0.88,
          1.0,
        )

        // 3. Combined tire horizontal force vector (magenta when sliding, amber when gripping)
        const sliding = w.combinedSlip > 1.05
        writeSeg(
          cp.x,
          cp.y + 0.05,
          cp.z,
          cp.x + w.worldForceVec.x * forceScale,
          cp.y + 0.05 + w.worldForceVec.y * forceScale,
          cp.z + w.worldForceVec.z * forceScale,
          1.0,
          sliding ? 0.22 : 0.72,
          sliding ? 0.7 : 0.2,
        )
      }

      posAttr.needsUpdate = true
      colAttr.needsUpdate = true
    },
  }
}
