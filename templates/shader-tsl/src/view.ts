import { ResourceScope } from '@lab/core'
import { bloom } from 'three/addons/tsl/display/BloomNode.js'
import {
  color,
  cos,
  dot,
  float,
  mix,
  normalLocal,
  normalView,
  pass,
  positionLocal,
  positionViewDirection,
  pow,
  sin,
  uniform,
} from 'three/tsl'
import {
  Color,
  DirectionalLight,
  FogExp2,
  HemisphereLight,
  IcosahedronGeometry,
  Mesh,
  MeshStandardNodeMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  RenderPipeline,
  Scene,
  type WebGPURenderer,
} from 'three/webgpu'
import type { ShaderSimState } from './sim.ts'

export type CameraPreset = 'hero' | 'overview'

export interface ShaderTuning {
  waveAmp: number
  waveFreq: number
  spinSpeed: number
  bloomStrength: number
}

export interface ShaderView {
  readonly scene: Scene
  readonly camera: PerspectiveCamera
  render(state: ShaderSimState, tuning: ShaderTuning, orbitActive: boolean): void
  setCameraPreset(preset: CameraPreset): void
  resize(width: number, height: number): void
  dispose(): void
}

export function createShaderView(
  renderer: WebGPURenderer,
  width: number,
  height: number,
  initialTuning: ShaderTuning,
): ShaderView {
  const scope = new ResourceScope()
  const scene = new Scene()
  scene.background = new Color('#0d1020')
  scene.fog = new FogExp2('#0d1020', 0.04)

  const camera = new PerspectiveCamera(42, Math.max(1, width) / Math.max(1, height), 0.1, 100)
  let preset: CameraPreset = 'hero'

  scene.add(new HemisphereLight('#9cc6ff', '#1c1833', 0.85))
  const key = new DirectionalLight('#ffe9c4', 2.0)
  key.position.set(6, 9, 7)
  scene.add(key)

  const uTime = uniform(0)
  const uAmp = uniform(initialTuning.waveAmp)
  const uFreq = uniform(initialTuning.waveFreq)

  const wave = sin(positionLocal.y.mul(uFreq).add(uTime.mul(2.0)))
    .mul(cos(positionLocal.x.mul(uFreq).sub(uTime.mul(1.3))))
    .mul(uAmp)

  const fresnel = pow(float(1).sub(dot(normalView, positionViewDirection).clamp(0, 1)), 2.6)
  const baseColor = mix(color('#1f56d9'), color('#ff70b8'), wave.add(0.5).clamp(0, 1))
  const rimColor = color('#7ef6ff').mul(fresnel.mul(1.8))

  const orbMaterial = new MeshStandardNodeMaterial({ roughness: 0.25, metalness: 0.35 })
  orbMaterial.positionNode = positionLocal.add(normalLocal.mul(wave))
  orbMaterial.colorNode = baseColor
  orbMaterial.emissiveNode = rimColor
  scope.trackMaterial(orbMaterial)

  const orb = new Mesh(scope.track(new IcosahedronGeometry(1.5, 5)), orbMaterial)
  orb.position.set(0, 1.8, 0)
  scene.add(orb)

  const floor = new Mesh(
    scope.track(new PlaneGeometry(28, 28)),
    scope.trackMaterial(
      new MeshStandardNodeMaterial({ color: '#14192e', roughness: 0.8, metalness: 0.1 }),
    ),
  )
  floor.rotation.x = -Math.PI / 2
  scene.add(floor)

  const pipeline = scope.track(new RenderPipeline(renderer))
  const scenePass = scope.track(pass(scene, camera))
  const sceneColor = scenePass.getTextureNode('output')
  const bloomPass = scope.track(bloom(sceneColor, initialTuning.bloomStrength, 0.35, 0.65))
  pipeline.outputNode = sceneColor.add(bloomPass)

  return {
    scene,
    camera,
    render(state, tuning, orbitActive) {
      uTime.value = state.elapsed
      uAmp.value = tuning.waveAmp
      uFreq.value = tuning.waveFreq
      bloomPass.strength.value = tuning.bloomStrength

      orb.rotation.y = state.elapsed * tuning.spinSpeed

      if (!orbitActive) {
        if (preset === 'overview') {
          camera.position.set(0, 8.5, 9.5)
          camera.lookAt(0, 1.5, 0)
        } else {
          camera.position.set(0, 2.5, 6.2)
          camera.lookAt(0, 1.8, 0)
        }
      }

      pipeline.render()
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
