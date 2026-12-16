import type { ResourceScope } from '@lab/core'
import {
  attribute,
  dot,
  normalView,
  positionLocal,
  positionViewDirection,
  smoothstep,
  uniform,
  uv,
  vec3,
} from 'three/tsl'
import {
  AdditiveBlending,
  BufferGeometry,
  ConeGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshBasicNodeMaterial,
  type PerspectiveCamera,
  type Scene,
  Sprite,
  SpriteNodeMaterial,
  Vector3,
} from 'three/webgpu'
import type { Atmosphere } from '../shaders/atmosphere.ts'
import type { ShipPresetId } from '../sim/types.ts'
import { unitHash, type Weather } from '../sim/weather.ts'
import { dropRate, RainMotion } from './rain-motion.ts'

// Tapered drops in view space, in one batch. Depth testing lets a sail or
// roof shelter the view. Project the wind onto the camera's right axis.
function makeRain(scope: ResourceScope, air: Atmosphere) {
  const geometry = scope.track(new BufferGeometry())
  const pos: number[] = [],
    color: number[] = [],
    shape: number[] = []
  let seed = 0
  const random = () => unitHash(6947, seed++)
  for (let i = 0; i < 1900; i++) {
    const x = random(),
      y = random(),
      d = 2.4 + random() ** 0.76 * 52
    const len = (0.15 + 0.35 * random()) * Math.min(1, d * 0.1)
    const a = (0.16 + 0.72 * random()) / (1 + d * 0.014)
    const radius = d * (0.00038 + random() * 0.00056)
    const rate = dropRate(13 + 6 * random(), d)
    for (const [side = 0, k = 0] of [
      [0, 0],
      [-1, 0.63],
      [1, 0.63],
      [-1, 0.63],
      [1, 0.63],
      [0, 1],
    ]) {
      pos.push(x, y, d)
      color.push(0.64, 0.83, 1, k === 0.63 ? a : 0)
      shape.push(radius * side, len * k, rate)
    }
  }
  geometry.setAttribute('position', new Float32BufferAttribute(pos, 3))
  geometry.setAttribute('color', new Float32BufferAttribute(color, 4))
  geometry.setAttribute('drop', new Float32BufferAttribute(shape, 3))
  const mat = scope.track(
    new MeshBasicNodeMaterial({
      vertexColors: true,
      transparent: true,
      side: DoubleSide,
      depthWrite: false,
      fog: false,
    }),
  )
  const motion = new RainMotion()
  const drift = uniform(0),
    fall = uniform(0),
    tilt = uniform(0),
    span = uniform(1),
    aspect = uniform(1)
  const attr = attribute('drop', 'vec3')
  const height = positionLocal.z.mul(span)
  const x = positionLocal.x.add(attr.z.mul(drift)).fract().sub(0.5).mul(height).mul(aspect)
  const y = positionLocal.y.sub(attr.z.mul(fall)).fract().sub(0.5).mul(height)
  mat.positionNode = vec3(
    x.add(attr.x).add(attr.y.mul(tilt)),
    y.sub(attr.y),
    positionLocal.z.negate(),
  )
  const mesh = new Mesh(geometry, mat)
  mesh.frustumCulled = false
  mesh.renderOrder = 19
  const right = new Vector3()
  return {
    mesh,
    update(camera: PerspectiveCamera) {
      mesh.visible = air.rain.value > 0.008
      right.set(1, 0, 0).applyQuaternion(camera.quaternion)
      span.value = Math.tan((camera.fov * Math.PI) / 360) * 2.12
      aspect.value = camera.aspect
      tilt.value = right.dot(air.wind.value) * 0.44
      motion.advance(air.clock.value, span.value, aspect.value, tilt.value)
      if (!mesh.visible) return
      mesh.position.copy(camera.position)
      mesh.quaternion.copy(camera.quaternion)
      drift.value = motion.drift
      fall.value = motion.fall
      mat.opacity = 0.61 * air.rain.value * (1 - air.night.value * 0.45)
    },
  }
}

function makeLightning(scope: ResourceScope) {
  const pos: number[] = []
  function branch(x: number, y: number, dx: number, n: number, width: number, seed: number) {
    for (let i = 0; i < n; i++) {
      const nx = x + dx + (unitHash(seed, i) - 0.5) * 8,
        ny = y - 5
      pos.push(
        x - width,
        y,
        0,
        x + width,
        y,
        0,
        nx - width,
        ny,
        0,
        nx - width,
        ny,
        0,
        x + width,
        y,
        0,
        nx + width,
        ny,
        0,
      )
      if (width > 0.2 && i % 5 === 2) branch(x, y, (i % 2 ? 1 : -1) * 3, 5, 0.12, seed + i)
      x = nx
      y = ny
    }
  }
  branch(0, 105, 0.26, 21, 0.34, 761)
  const geo = scope.track(new BufferGeometry())
  geo.setAttribute('position', new Float32BufferAttribute(pos, 3))
  const mat = scope.track(
    new MeshBasicNodeMaterial({
      color: 0xe1f3ff,
      side: DoubleSide,
      blending: AdditiveBlending,
      transparent: true,
      fog: false,
      depthWrite: false,
    }),
  )
  const bolt = new Mesh(geo, mat)
  bolt.renderOrder = 8
  return bolt
}

export function createWeatherFx(
  scene: Scene,
  scope: ResourceScope,
  air: Atmosphere,
  weather: Weather,
) {
  const rain = makeRain(scope, air)
  const bolt = makeLightning(scope)
  scene.add(rain.mesh, bolt)
  const glowMat = scope.track(
    new SpriteNodeMaterial({
      color: 0xffb23c,
      transparent: true,
      depthWrite: false,
      fog: false,
      blending: AdditiveBlending,
    }),
  )
  const emission = uniform(0)
  glowMat.opacityNode = smoothstep(0, 0.5, uv().sub(0.5).length()).oneMinus().pow(3).mul(emission)
  function glow(root: Group, x: number, y: number, z: number, size: number) {
    const sprite = new Sprite(glowMat)
    sprite.position.set(x, y, z)
    sprite.scale.set(size, size, 1)
    sprite.renderOrder = 10
    root.add(sprite)
  }
  const beacons: Group[] = []
  function lighthouse(root: Group) {
    const pivot = new Group()
    pivot.position.y = 15.81
    root.add(pivot)
    glow(pivot, 0, 0, 0, 14)
    const cone = scope.track(new ConeGeometry(8.4, 104, 20, 1, true))
    cone.rotateZ(Math.PI / 2)
    cone.translate(52, 0, 0)
    const mat = scope.track(
      new MeshBasicNodeMaterial({
        color: 0xffda87,
        transparent: true,
        blending: AdditiveBlending,
        depthWrite: false,
        side: DoubleSide,
        fog: false,
      }),
    )
    mat.opacityNode = positionLocal.x
      .div(104)
      .oneMinus()
      .pow(1.6)
      .mul(emission)
      .mul(0.14)
      .mul(smoothstep(0, 0.61, dot(normalView, positionViewDirection).abs()))
    const beam = new Mesh(cone, mat)
    beam.rotation.z = -0.085
    pivot.add(beam)
    beacons.push(pivot)
  }
  function lanterns(root: Group, preset: ShipPresetId) {
    if (preset === 'sloop') glow(root, 0, 2.16, 5.65, 2.6)
    else if (preset === 'brigantine') for (const x of [-0.58, 0.58]) glow(root, x, 2.36, 8.18, 2.6)
    else for (const x of [-1.54, 0, 1.54]) glow(root, x, 2.65, 11.21, 2.9)
  }
  function update(camera: PerspectiveCamera) {
    const w = weather.local,
      t = air.clock.value
    rain.update(camera)
    emission.value =
      Math.min(1, air.night.value + air.sunset.value * 0.32 + w.rain * 0.68 + w.mist * 0.63) *
      (0.94 + 0.06 * Math.sin(t * 10))
    for (const tower of beacons) {
      tower.rotation.y = t * 0.64
      tower.visible = emission.value > 0.01
    }
    bolt.visible = w.flash > 0.05
    if (bolt.visible) {
      const a = w.lightningBearing
      bolt.position.set(
        camera.position.x + Math.sin(a) * 310,
        0,
        camera.position.z - Math.cos(a) * 310,
      )
      bolt.rotation.y = -a
      bolt.material.opacity = w.flash * 0.85
    }
  }
  return { update, lighthouse, lanterns }
}
