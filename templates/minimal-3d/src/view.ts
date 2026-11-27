import { ResourceScope } from '@lab/core'
import {
  BoxGeometry,
  CapsuleGeometry,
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
} from 'three/webgpu'
import type { SimState } from './sim.ts'

export type CameraPreset = 'gameplay' | 'overview'

export interface ViewTuning {
  bobSpeed: number
  fogDensity: number
}

export interface GameView {
  readonly scene: Scene
  readonly camera: PerspectiveCamera
  sync(state: SimState, tuning: ViewTuning, orbitActive: boolean): void
  setCameraPreset(preset: CameraPreset): void
  resize(width: number, height: number): void
  dispose(): void
}

const BG_COLOR = '#162033'

export function createView(width: number, height: number, fogDensity: number): GameView {
  const scope = new ResourceScope()
  const scene = new Scene()
  scene.background = new Color(BG_COLOR)
  scene.fog = new FogExp2(BG_COLOR, fogDensity)

  const camera = new PerspectiveCamera(42, Math.max(1, width) / Math.max(1, height), 0.1, 120)
  let activePreset: CameraPreset = 'gameplay'

  const hemi = new HemisphereLight('#b8d8ff', '#2a3444', 0.9)
  scene.add(hemi)

  const sun = new DirectionalLight('#fff1d6', 2.4)
  sun.position.set(10, 16, 10)
  sun.castShadow = true
  sun.shadow.mapSize.set(1024, 1024)
  sun.shadow.camera.near = 1
  sun.shadow.camera.far = 45
  sun.shadow.camera.left = -12
  sun.shadow.camera.right = 12
  sun.shadow.camera.top = 12
  sun.shadow.camera.bottom = -12
  sun.shadow.bias = -0.0005
  scene.add(sun)

  const floor = new Mesh(
    scope.track(new BoxGeometry(16, 0.5, 16)),
    scope.trackMaterial(
      new MeshStandardNodeMaterial({ color: '#27364c', roughness: 0.85, metalness: 0.05 }),
    ),
  )
  floor.position.set(0, -0.25, 0)
  floor.receiveShadow = true
  scene.add(floor)

  const grid = new GridHelper(16, 16, '#4c678d', '#31445f')
  grid.position.y = 0.01
  scope.trackObject(grid)
  scene.add(grid)

  const player = new Mesh(
    scope.track(new CapsuleGeometry(0.42, 0.75, 6, 12)),
    scope.trackMaterial(
      new MeshStandardNodeMaterial({ color: '#61d0ff', roughness: 0.35, metalness: 0.1 }),
    ),
  )
  player.castShadow = true
  player.receiveShadow = true
  player.position.set(0, 0.8, 0)
  scene.add(player)

  const beacon = new Mesh(
    scope.track(new OctahedronGeometry(0.5, 0)),
    scope.trackMaterial(
      new MeshStandardNodeMaterial({
        color: '#ffbe4f',
        emissive: '#ff9626',
        emissiveIntensity: 0.75,
        roughness: 0.25,
        metalness: 0.2,
      }),
    ),
  )
  beacon.castShadow = true
  beacon.position.set(0, 1.0, -3)
  scene.add(beacon)

  const applyCamera = (state: SimState) => {
    if (activePreset === 'overview') {
      camera.position.set(0, 19, 15)
      camera.lookAt(0, 0, 0)
      return
    }
    camera.position.set(state.playerX, 9.5, state.playerZ + 11.5)
    camera.lookAt(state.playerX, 0.6, state.playerZ)
  }

  return {
    scene,
    camera,
    sync(state, tuning, orbitActive) {
      if (scene.fog instanceof FogExp2) {
        scene.fog.density = tuning.fogDensity
      }
      player.position.set(state.playerX, 0.8, state.playerZ)
      player.rotation.y = state.playerYaw

      beacon.position.set(
        state.targetX,
        0.95 + Math.sin(state.elapsed * tuning.bobSpeed) * 0.22,
        state.targetZ,
      )
      beacon.rotation.y = state.elapsed * 1.4
      beacon.rotation.x = state.elapsed * 0.6

      if (!orbitActive) {
        applyCamera(state)
      }
    },
    setCameraPreset(preset) {
      activePreset = preset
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
