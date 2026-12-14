import { expect, test } from 'bun:test'
import { Matrix4, Vector3 } from 'three/webgpu'
import { HelmCameraRig, screenToTraverse } from '../src/camera.ts'
import {
  computeAimPreview,
  DEFAULT_ELEVATION_DEG,
  MAX_ELEVATION_DEG,
  MAX_TRAVERSE_DEG,
} from '../src/sim/gunnery.ts'
import { createShipConfig, HullState } from '../src/sim/types.ts'
import { buildParams } from '../src/sim/waves.ts'

for (const preset of ['chase', 'broadside'] as const) {
  for (const side of [-1, 1] as const) {
    test(`${preset} on ${side === 1 ? 'right' : 'left'} moves the guide in the direction of a drag`, () => {
      const hull = new HullState()
      const config = createShipConfig()
      const waves = buildParams(0)
      const rig = new HelmCameraRig(390 / 844)
      rig.setPreset(preset)
      rig.setBroadsideSide(side)
      rig.setAimFocus(true, side)
      const matrix = new Matrix4()
      for (let i = 0; i < 120; i++) rig.update(matrix, 16, 1, 0, 0, 1 / 60)
      rig.camera.updateMatrixWorld()
      const guideX = (screenDeg: number, elevation = DEFAULT_ELEVATION_DEG) => {
        const { landingPos: p } = computeAimPreview(
          side,
          elevation,
          screenToTraverse(side, screenDeg),
          hull,
          config,
          [],
          waves,
          0,
        )
        return new Vector3(p.x, p.y, p.z).project(rig.camera).x
      }
      const center = guideX(0)
      expect(guideX(-8)).toBeLessThan(center)
      expect(guideX(8)).toBeGreaterThan(center)
      for (const end of [-MAX_TRAVERSE_DEG, MAX_TRAVERSE_DEG]) {
        expect(Math.abs(guideX(end, MAX_ELEVATION_DEG))).toBeLessThan(0.97)
      }
    })
  }
}
