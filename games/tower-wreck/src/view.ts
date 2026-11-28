import { ResourceScope } from '@lab/core'
import {
  BoxGeometry,
  Color,
  DirectionalLight,
  FogExp2,
  GridHelper,
  HemisphereLight,
  Mesh,
  MeshStandardNodeMaterial,
  OctahedronGeometry,
  PerspectiveCamera,
  Scene,
  SphereGeometry,
  TorusGeometry,
} from 'three/webgpu'
import type { TowerSim } from './sim.ts'

export type CameraPreset = 'gameplay' | 'overview'

export interface TowerView {
  readonly scene: Scene
  readonly camera: PerspectiveCamera
  addTrauma(amount: number): void
  sync(sim: TowerSim, frameDt: number, shakeIntensity: number, orbitActive: boolean): void
  setCameraPreset(preset: CameraPreset): void
  resize(width: number, height: number): void
  dispose(): void
}

const CRATE_COLORS = ['#e69645', '#d96b43', '#c85a4a'] as const

export function createTowerView(width: number, height: number, sim: TowerSim): TowerView {
  const scope = new ResourceScope()
  const scene = new Scene()
  scene.background = new Color('#131926')
  scene.fog = new FogExp2('#131926', 0.014)

  const camera = new PerspectiveCamera(44, Math.max(1, width) / Math.max(1, height), 0.1, 140)
  let preset: CameraPreset = 'gameplay'
  let trauma = 0

  scene.add(new HemisphereLight('#c4dcff', '#272c38', 0.95))

  const sun = new DirectionalLight('#ffebd0', 2.4)
  sun.position.set(11, 18, 12)
  sun.castShadow = true
  sun.shadow.mapSize.set(1024, 1024)
  sun.shadow.camera.near = 1
  sun.shadow.camera.far = 50
  sun.shadow.camera.left = -14
  sun.shadow.camera.right = 14
  sun.shadow.camera.top = 14
  sun.shadow.camera.bottom = -14
  sun.shadow.bias = -0.0005
  scene.add(sun)

  // Arena plinth + rim
  const floor = new Mesh(
    scope.track(new BoxGeometry(20, 1, 20)),
    scope.trackMaterial(
      new MeshStandardNodeMaterial({ color: '#243044', roughness: 0.88, metalness: 0.08 }),
    ),
  )
  floor.position.set(0, -0.5, 0)
  floor.receiveShadow = true
  scene.add(floor)

  const grid = new GridHelper(20, 20, '#465d82', '#2c3c56')
  grid.position.y = 0.01
  scope.trackObject(grid)
  scene.add(grid)

  // Player wrecking orb + glowing ring accent
  const playerMesh = new Mesh(
    scope.track(new SphereGeometry(0.72, 24, 18)),
    scope.trackMaterial(
      new MeshStandardNodeMaterial({
        color: '#4fd2ff',
        emissive: '#136899',
        emissiveIntensity: 0.45,
        roughness: 0.22,
        metalness: 0.35,
      }),
    ),
  )
  playerMesh.castShadow = true
  const orbRing = new Mesh(
    scope.track(new TorusGeometry(0.74, 0.055, 8, 24)),
    scope.trackMaterial(
      new MeshStandardNodeMaterial({
        color: '#a8f0ff',
        emissive: '#64dcff',
        emissiveIntensity: 0.9,
        roughness: 0.2,
      }),
    ),
  )
  playerMesh.add(orbRing)
  scene.add(playerMesh)

  const crateMaterials = CRATE_COLORS.map((hex) =>
    scope.trackMaterial(
      new MeshStandardNodeMaterial({ color: hex, roughness: 0.62, metalness: 0.06 }),
    ),
  )
  const knockedMat = scope.trackMaterial(
    new MeshStandardNodeMaterial({
      color: '#ffdf78',
      emissive: '#a65c12',
      emissiveIntensity: 0.3,
      roughness: 0.5,
    }),
  )
  const beamMat = scope.trackMaterial(
    new MeshStandardNodeMaterial({ color: '#7888a4', roughness: 0.48, metalness: 0.25 }),
  )
  const crownMat = scope.trackMaterial(
    new MeshStandardNodeMaterial({
      color: '#ffd447',
      emissive: '#ff9d1c',
      emissiveIntensity: 0.7,
      roughness: 0.2,
      metalness: 0.55,
    }),
  )

  const specs = sim.getBlockSpecs()
  const blockMeshes: Array<{ mesh: Mesh; isCrown: boolean }> = specs.map((spec) => {
    const geo =
      spec.kind === 'crown'
        ? scope.track(new OctahedronGeometry(spec.hx * 1.25, 0))
        : scope.track(new BoxGeometry(spec.hx * 2, spec.hy * 2, spec.hz * 2))
    const mat =
      spec.kind === 'crown'
        ? crownMat
        : spec.kind === 'beam'
          ? beamMat
          : (crateMaterials[spec.colorIndex] ?? crateMaterials[0] ?? beamMat)
    const mesh = new Mesh(geo, mat)
    mesh.castShadow = true
    mesh.receiveShadow = true
    scene.add(mesh)
    return { mesh, isCrown: spec.kind === 'crown' }
  })

  return {
    scene,
    camera,
    addTrauma(amount) {
      trauma = Math.min(1, trauma + amount)
    },
    sync(activeSim, frameDt, shakeIntensity, orbitActive) {
      trauma = Math.max(0, trauma - frameDt * 2.2)
      const p = activeSim.getPlayerBody()
      playerMesh.position.set(p.x, p.y, p.z)
      playerMesh.quaternion.set(p.qx, p.qy, p.qz, p.qw)

      const bodies = activeSim.getBlockBodies()
      for (let i = 0; i < blockMeshes.length; i++) {
        const entry = blockMeshes[i]
        const body = bodies[i]
        if (!entry || !body) continue
        entry.mesh.position.set(body.x, body.y, body.z)
        entry.mesh.quaternion.set(body.qx, body.qy, body.qz, body.qw)
        if (body.knocked && !entry.isCrown && entry.mesh.material !== knockedMat) {
          entry.mesh.material = knockedMat
        }
      }

      if (!orbitActive) {
        const shake = trauma * trauma * shakeIntensity
        const sx = shake * Math.sin(activeSim.elapsed * 47.3)
        const sy = shake * Math.cos(activeSim.elapsed * 53.7)
        if (preset === 'overview') {
          camera.position.set(sx, 17.5 + sy, 16.5)
          camera.lookAt(0, 1.5, -1)
        } else {
          camera.position.set(p.x * 0.55 + sx, 6.2 + sy, p.z + 10.2)
          camera.lookAt(p.x * 0.35, 1.5, p.z - 4.8)
        }
      }
    },
    setCameraPreset(next) {
      preset = next
    },
    resize(w, h) {
      camera.aspect = Math.max(1, w) / Math.max(1, h)
      camera.updateProjectionMatrix()
    },
    dispose() {
      scope.trackObject(scene)
      scene.clear()
      scope.dispose()
    },
  }
}
