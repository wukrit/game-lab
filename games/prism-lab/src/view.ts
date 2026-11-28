import { ResourceScope } from '@lab/core'
import { bloom } from 'three/addons/tsl/display/BloomNode.js'
import {
  abs,
  color,
  cos,
  dot,
  float,
  floor,
  fract,
  mix,
  normalLocal,
  normalView,
  pass,
  positionLocal,
  positionViewDirection,
  pow,
  sin,
  step,
  uniform,
} from 'three/tsl'
import {
  Color,
  DirectionalLight,
  FogExp2,
  Group,
  HemisphereLight,
  IcosahedronGeometry,
  Mesh,
  MeshStandardNodeMaterial,
  OctahedronGeometry,
  PerspectiveCamera,
  PlaneGeometry,
  RenderPipeline,
  Scene,
  TorusGeometry,
  type WebGPURenderer,
} from 'three/webgpu'
import { getLookPreset, type LookPreset, type PrismSimState } from './sim.ts'

export type CameraPreset = 'hero' | 'overview'

export interface PrismTuning {
  waveAmp: number
  waveFreq: number
  spinSpeed: number
  ringSpeed: number
  bloomStrength: number
}

export interface PrismView {
  readonly scene: Scene
  readonly camera: PerspectiveCamera
  render(state: PrismSimState, tuning: PrismTuning, orbitActive: boolean): void
  setCameraPreset(preset: CameraPreset): void
  resize(width: number, height: number): void
  dispose(): void
}

const LOOK_BG: Record<LookPreset, string> = {
  iridescent: '#0c1022',
  toon: '#172844',
  ps1: '#14171c',
  synthwave: '#140624',
}

export function createPrismView(
  renderer: WebGPURenderer,
  width: number,
  height: number,
  initialTuning: PrismTuning,
): PrismView {
  const scope = new ResourceScope()
  const scene = new Scene()
  const bgColor = new Color(LOOK_BG.iridescent)
  const fog = new FogExp2(LOOK_BG.iridescent, 0.038)
  scene.background = bgColor
  scene.fog = fog

  const camera = new PerspectiveCamera(42, Math.max(1, width) / Math.max(1, height), 0.1, 100)
  let preset: CameraPreset = 'hero'

  scene.add(new HemisphereLight('#a6ceff', '#1f1838', 0.9))
  const key = new DirectionalLight('#ffe8c4', 2.2)
  key.position.set(6, 9, 7)
  scene.add(key)

  // Shared reactive TSL uniforms (0=iridescent, 1=toon, 2=ps1, 3=synthwave)
  const uTime = uniform(0)
  const uAmp = uniform(initialTuning.waveAmp)
  const uFreq = uniform(initialTuning.waveFreq)
  const uPulse = uniform(0)
  const uLook = uniform(0)

  const isToon = step(0.5, uLook).mul(float(1).sub(step(1.5, uLook)))
  const isPs1 = step(1.5, uLook).mul(float(1).sub(step(2.5, uLook)))
  const isSynth = step(2.5, uLook)

  const wave = sin(positionLocal.y.mul(uFreq).add(uTime.mul(2.1)))
    .mul(cos(positionLocal.x.mul(uFreq).sub(uTime.mul(1.4))))
    .mul(uAmp.add(uPulse.mul(0.32)))

  // Snap vertex grid slightly in PS1 mode for authentic retro jitter
  const displaced = positionLocal.add(normalLocal.mul(wave))
  const snapped = floor(displaced.mul(7.5)).div(7.5)
  const finalPos = mix(displaced, snapped, isPs1)

  const ndotv = dot(normalView, positionViewDirection).clamp(0, 1)
  const fresnel = pow(float(1).sub(ndotv), 2.5)

  // 4 distinct palettes & shading rules in one composable TSL graph
  const iridBase = mix(color('#1f56d9'), color('#ff70b8'), wave.add(0.5).clamp(0, 1))
  const iridEmissive = color('#7ef6ff').mul(fresnel.mul(1.6).add(uPulse.mul(1.4)))

  const toonBand = floor(ndotv.mul(3.5)).div(3.0)
  const toonBase = mix(color('#ff6b4a'), color('#ffe270'), toonBand)
  const toonOutline = step(0.72, float(1).sub(ndotv))
  const toonEmissive = color('#fff3c4').mul(uPulse.mul(1.1)).sub(toonOutline.mul(0.35)).clamp(0, 2)

  const ps1Quant = floor(wave.add(0.5).clamp(0, 1).mul(4.0)).div(4.0)
  const ps1Base = mix(color('#4e6b58'), color('#c7d9a7'), ps1Quant)
  const ps1Emissive = color('#a3ff9e').mul(uPulse.mul(0.9))

  const synthGrid = step(0.86, abs(sin(positionLocal.y.mul(12.0).add(uTime.mul(3.0)))))
  const synthBase = mix(color('#21093d'), color('#ff2e97'), synthGrid)
  const synthEmissive = color('#00f5ff').mul(
    fresnel.mul(2.1).add(synthGrid.mul(0.85)).add(uPulse.mul(1.6)),
  )

  const finalColor = mix(mix(mix(iridBase, toonBase, isToon), ps1Base, isPs1), synthBase, isSynth)
  const finalEmissive = mix(
    mix(mix(iridEmissive, toonEmissive, isToon), ps1Emissive, isPs1),
    synthEmissive,
    isSynth,
  )

  const orbMaterial = new MeshStandardNodeMaterial({ roughness: 0.25, metalness: 0.35 })
  orbMaterial.positionNode = finalPos
  orbMaterial.colorNode = finalColor
  orbMaterial.emissiveNode = finalEmissive
  scope.trackMaterial(orbMaterial)

  const orb = new Mesh(scope.track(new IcosahedronGeometry(1.45, 5)), orbMaterial)
  orb.position.set(0, 1.95, 0)
  scene.add(orb)

  // Halo ring + 8 orbiting crystal prisms
  const ringGroup = new Group()
  ringGroup.position.set(0, 1.95, 0)
  scene.add(ringGroup)

  const haloMat = scope.trackMaterial(
    new MeshStandardNodeMaterial({
      color: '#5ecbff',
      emissive: '#3896ff',
      emissiveIntensity: 0.65,
      roughness: 0.2,
      metalness: 0.6,
    }),
  )
  const halo = new Mesh(scope.track(new TorusGeometry(2.55, 0.04, 8, 48)), haloMat)
  halo.rotation.x = Math.PI / 2 + 0.22
  ringGroup.add(halo)

  const prismGeo = scope.track(new OctahedronGeometry(0.24, 0))
  const prismMat = scope.trackMaterial(
    new MeshStandardNodeMaterial({
      color: '#ff96d0',
      emissive: '#ff4da6',
      emissiveIntensity: 0.6,
      roughness: 0.22,
      metalness: 0.4,
    }),
  )
  const prisms: Mesh[] = []
  for (let i = 0; i < 8; i++) {
    const angle = (i / 8) * Math.PI * 2
    const prism = new Mesh(prismGeo, prismMat)
    prism.position.set(Math.cos(angle) * 2.55, Math.sin(angle * 2) * 0.35, Math.sin(angle) * 2.55)
    ringGroup.add(prism)
    prisms.push(prism)
  }

  // Subtle TSL procedural grid floor
  const floorMat = new MeshStandardNodeMaterial({ roughness: 0.85, metalness: 0.15 })
  const gx = abs(fract(positionLocal.x.mul(0.5)).sub(0.5))
  const gy = abs(fract(positionLocal.y.mul(0.5).add(uTime.mul(0.25))).sub(0.5))
  const gridLine = step(0.46, gx).add(step(0.46, gy)).clamp(0, 1)
  const gridColor = mix(color('#2d4778'), color('#ff2e97'), isSynth)
  floorMat.colorNode = mix(color('#11162a'), gridColor, gridLine.mul(0.55))
  floorMat.emissiveNode = gridColor.mul(gridLine.mul(float(0.35).add(uPulse.mul(0.7))))
  scope.trackMaterial(floorMat)

  const floorMesh = new Mesh(scope.track(new PlaneGeometry(36, 36)), floorMat)
  floorMesh.rotation.x = -Math.PI / 2
  scene.add(floorMesh)

  const pipeline = scope.track(new RenderPipeline(renderer))
  const scenePass = scope.track(pass(scene, camera))
  const sceneColor = scenePass.getTextureNode('output')
  const bloomPass = scope.track(bloom(sceneColor, initialTuning.bloomStrength, 0.35, 0.62))
  pipeline.outputNode = sceneColor.add(bloomPass)

  return {
    scene,
    camera,
    render(state, tuning, orbitActive) {
      const look = getLookPreset(state)
      bgColor.set(LOOK_BG[look])
      fog.color.copy(bgColor)

      uTime.value = state.elapsed
      uAmp.value = tuning.waveAmp
      uFreq.value = tuning.waveFreq
      uPulse.value = state.pulse
      uLook.value = state.lookIndex
      bloomPass.strength.value =
        tuning.bloomStrength * (look === 'synthwave' ? 1.5 : look === 'ps1' ? 0.4 : 1.0) +
        state.pulse * 0.35

      orb.rotation.y = state.elapsed * tuning.spinSpeed
      ringGroup.rotation.y = -state.elapsed * tuning.ringSpeed
      for (let i = 0; i < prisms.length; i++) {
        const prism = prisms[i]
        if (!prism) continue
        prism.rotation.x = state.elapsed * 1.1 + i
        prism.rotation.y = state.elapsed * 0.9 + i * 0.5
        const scale = 1 + state.pulse * 0.45
        prism.scale.setScalar(scale)
      }

      if (!orbitActive) {
        if (preset === 'overview') {
          camera.position.set(0, 9.2, 9.5)
          camera.lookAt(0, 1.7, 0)
        } else {
          const dist = camera.aspect < 1 ? 6.8 / Math.max(0.58, camera.aspect) : 6.8
          const cx = Math.sin(state.yaw) * Math.cos(state.pitch) * dist
          const cy = 2.0 + Math.sin(state.pitch) * dist
          const cz = Math.cos(state.yaw) * Math.cos(state.pitch) * dist
          camera.position.set(cx, cy, cz)
          camera.lookAt(0, 1.9, 0)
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
