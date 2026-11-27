import { ResourceScope } from '@lab/core'
import {
  BoxGeometry,
  Color,
  DirectionalLight,
  FogExp2,
  HemisphereLight,
  Mesh,
  MeshStandardNodeMaterial,
  PerspectiveCamera,
  Scene,
  SphereGeometry,
} from 'three/webgpu'
import type { PhysicsSim } from './sim.ts'

export type CameraPreset = 'gameplay' | 'overview'

export interface PhysicsView {
  readonly scene: Scene
  readonly camera: PerspectiveCamera
  sync(sim: PhysicsSim, orbitActive: boolean): void
  setCameraPreset(preset: CameraPreset): void
  resize(width: number, height: number): void
  dispose(): void
}

export function createPhysicsView(width: number, height: number, crateCount: number): PhysicsView {
  const scope = new ResourceScope()
  const scene = new Scene()
  scene.background = new Color('#161d2b')
  scene.fog = new FogExp2('#161d2b', 0.014)

  const camera = new PerspectiveCamera(44, Math.max(1, width) / Math.max(1, height), 0.1, 140)
  let preset: CameraPreset = 'gameplay'

  scene.add(new HemisphereLight('#cfe2ff', '#2a2f3a', 0.9))
  const sun = new DirectionalLight('#ffefd1', 2.3)
  sun.position.set(12, 18, 10)
  sun.castShadow = true
  sun.shadow.mapSize.set(1024, 1024)
  sun.shadow.camera.left = -14
  sun.shadow.camera.right = 14
  sun.shadow.camera.top = 14
  sun.shadow.camera.bottom = -14
  scene.add(sun)

  const floor = new Mesh(
    scope.track(new BoxGeometry(20, 1, 20)),
    scope.trackMaterial(new MeshStandardNodeMaterial({ color: '#2b3648', roughness: 0.9 })),
  )
  floor.position.set(0, -0.5, 0)
  floor.receiveShadow = true
  scene.add(floor)

  const playerMesh = new Mesh(
    scope.track(new SphereGeometry(0.65, 24, 16)),
    scope.trackMaterial(
      new MeshStandardNodeMaterial({ color: '#58d2ff', roughness: 0.25, metalness: 0.2 }),
    ),
  )
  playerMesh.castShadow = true
  scene.add(playerMesh)

  const crateGeo = scope.track(new BoxGeometry(1, 1, 1))
  const crateMat = scope.trackMaterial(
    new MeshStandardNodeMaterial({ color: '#e69b49', roughness: 0.65, metalness: 0.05 }),
  )
  const crateMeshes: Mesh[] = []
  for (let i = 0; i < crateCount; i++) {
    const mesh = new Mesh(crateGeo, crateMat)
    mesh.castShadow = true
    mesh.receiveShadow = true
    scene.add(mesh)
    crateMeshes.push(mesh)
  }

  return {
    scene,
    camera,
    sync(sim, orbitActive) {
      const p = sim.getPlayerBody()
      playerMesh.position.set(p.x, p.y, p.z)
      playerMesh.quaternion.set(p.qx, p.qy, p.qz, p.qw)

      const bodies = sim.getCrateBodies()
      for (let i = 0; i < crateMeshes.length; i++) {
        const mesh = crateMeshes[i]
        const body = bodies[i]
        if (!mesh || !body) continue
        mesh.position.set(body.x, body.y, body.z)
        mesh.quaternion.set(body.qx, body.qy, body.qz, body.qw)
      }

      if (!orbitActive) {
        if (preset === 'overview') {
          camera.position.set(0, 18, 17)
          camera.lookAt(0, 1, 0)
        } else {
          camera.position.set(p.x * 0.6, 6.5, p.z + 10.5)
          camera.lookAt(p.x * 0.4, 1.2, p.z - 4)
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
