import type { ResourceScope } from '@lab/core'
import { attribute, positionLocal, vec3 } from 'three/tsl'
import { DoubleSide, Mesh, MeshLambertNodeMaterial, type Scene } from 'three/webgpu'
import type { Atmosphere } from '../shaders/atmosphere.ts'
import { createSurfaceFog } from '../shaders/fog.ts'
import { WaveSample } from '../sim/types.ts'
import { BOTTLE, type Point, type Voyage } from '../sim/voyage.ts'
import { sampleFast, wrapTime } from '../sim/waves.ts'
import type { HelmWorld } from '../sim/world.ts'
import { FLAG_MAST_Z, ferryModel, villageModel } from './harbor.ts'
import { Facets } from './life-models.ts'

const brass = 0xf1a933,
  iron = 0x273945,
  ivory = 0xffefd0,
  amber = 0xffdf64
// One faceted surface of revolution per model. Each band is [height, radius, color].
type Band = [number, number, number]
function lathe(bands: Band[]) {
  const f = new Facets()
  function point([y, r]: Band, i: number): [number, number, number] {
    const a = (i * Math.PI) / 6
    return [Math.cos(a) * r, y, Math.sin(a) * r]
  }
  for (let j = 1; j < bands.length; j++) {
    const a = bands[j - 1],
      b = bands[j]
    if (!a || !b) continue
    for (let i = 0; i < 12; i++)
      f.quad(b[2], point(a, i), point(b, i), point(b, i + 1), point(a, i + 1))
  }
  return f
}
const base: Band[] = [
  [-0.68, 0.69, iron],
  [0.12, 1.13, iron],
  [0.31, 1.13, brass],
  [0.42, 1.04, ivory],
  [0.64, 0.9, 0xb25232],
  [0.73, 0.88, iron],
  [0.78, 0.26, brass],
]
function lanternModel() {
  const f = lathe([
    ...base,
    [2.8, 0.12, iron],
    [2.88, 0.43, brass],
    [3.02, 0.43, iron],
    [3.73, 0.35, amber],
    [3.84, 0.48, iron],
    [4.1, 0.12, brass],
    [4.95, 0.06, iron],
    [5, 0, amber],
  ])
  f.quad(amber, [0, 4.9, 0], [1.3, 4.75, 0.28], [0.86, 4.44, 0.12], [0, 4.23, 0])
  f.tri(brass, [0.86, 4.44, 0.12], [2.19, 4.22, 0.22], [0, 4.23, 0])
  return f.build()
}
// Remains of the net caught on the chest. The crew takes the marker aboard with it.
function floatModel() {
  const vermilion = 0xcd3a23
  const f = lathe([
    [-1.35, 0.06, iron],
    [-0.53, 0.09, iron],
    [-0.42, 0.47, vermilion],
    [0.12, 0.68, vermilion],
    [0.39, 0.67, ivory],
    [0.7, 0.5, vermilion],
    [0.84, 0.12, vermilion],
    [2.53, 0.075, iron],
    [2.57, 0, brass],
  ])
  f.quad(vermilion, [0, 2.46, 0], [0.71, 2.35, 0.18], [0.71, 1.61, 0.18], [0, 1.72, 0])
  f.tri(vermilion, [0.71, 2.35, 0.18], [1.67, 2.06, 0], [0.71, 1.61, 0.18])
  return f.build()
}
function bottleModel() {
  const glass = 0x199479
  return lathe([
    [-0.45, 0, glass],
    [-0.4, 0.39, glass],
    [0.17, 0.4, 0x0b655e],
    [0.68, 0.4, ivory],
    [0.93, 0.38, glass],
    [1.13, 0.18, 0x52c4a0],
    [1.48, 0.17, glass],
    [1.5, 0.23, 0x83e0b6],
    [1.62, 0.23, glass],
    [1.64, 0.165, brass],
    [1.83, 0.17, 0x9d5132],
    [1.83, 0, 0xd7944c],
  ]).build()
}
// Catch the light above the bottle and the tethered float, even on a muted phone.
function glintsModel() {
  const f = new Facets()
  for (let i = 0; i < 6; i++) {
    const x = Math.sin(i * 2.4) * (1 + i * 0.29),
      z = Math.cos(i * 2.4) * (1 + i * 0.29),
      y = 0.85 + (i % 3) * 0.72
    const d = i % 2 ? 0.27 : 0.19
    for (const s of [-1, 1]) {
      const h = d * 0.34
      f.tri(ivory, [x - h, y, z], [x, y + s * 2.1 * d, z], [x + h, y, z])
      f.tri(amber, [x, y - h, z], [x + s * 1.4 * d, y, z], [x, y + h, z])
      f.tri(ivory, [x, y, z - h], [x, y + s * 2.1 * d, z], [x, y, z + h])
      f.tri(amber, [x, y - h, z], [x, y, z + s * 1.4 * d], [x, y + h, z])
    }
  }
  return f.build()
}

export function createSeaMarks(
  scene: Scene,
  scope: ResourceScope,
  world: HelmWorld,
  air: Atmosphere,
  voyage: Voyage,
) {
  const material = scope.track(
    new MeshLambertNodeMaterial({ vertexColors: true, side: DoubleSide }),
  )
  material.setupFog = createSurfaceFog(air.fog)
  const color = attribute('color', 'vec3')
  material.emissiveNode = color
    .mul(air.night.mul(0.22).add(0.055))
    .add(vec3(1, 0.68, 0.12).mul(color.r.mul(color.g).smoothstep(0.48, 0.68)))
  const buoy = scope.track(lanternModel())
  function place(geometry: typeof buoy) {
    const mesh = new Mesh(scope.track(geometry), material)
    scene.add(mesh)
    return mesh
  }
  const walls = scope.track(new MeshLambertNodeMaterial({ vertexColors: true, side: DoubleSide }))
  // Only cloth and its yard extend above the roofline past the flagstaff.
  // Swing the painted hoist together and let the loose tips ripple independently.
  const reach = positionLocal.z
    .negate()
    .add(FLAG_MAST_Z)
    .max(0)
    .mul(positionLocal.y.smoothstep(9, 10))
  const phase = air.clock.mul(2.5)
  const flap = phase
    .sin()
    .mul(reach)
    .mul(0.12)
    .add(phase.mul(1.9).sub(reach.mul(1.45)).sin().mul(reach.sub(4.5).max(0)).mul(0.26))
  walls.positionNode = positionLocal.add(vec3(flap, flap.mul(0.23), 0))
  walls.setupFog = createSurfaceFog(air.fog)
  const lit = color.r
    .smoothstep(0.96, 1)
    .mul(color.g.smoothstep(0.46, 0.56))
    .mul(color.b.oneMinus().smoothstep(0.87, 0.91))
  walls.emissiveNode = color
    .mul(air.night.mul(-0.39).add(0.51))
    .add(vec3(1, 0.55, 0.08).mul(lit).mul(air.night.add(0.18)))
  const ports = voyage.ports.map((port) => {
    const key = port.id === 'smugglers-key'
    const town = new Mesh(scope.track(villageModel(key)), walls)
    town.name = port.name
    town.position.set(port.x, 0, port.z)
    town.rotation.y = key ? Math.PI : 0
    town.receiveShadow = town.castShadow = true
    scene.add(town)
    return { mesh: place(buoy), pos: { x: port.x, z: port.z + (key ? -10 : 10) } }
  })
  const ferry = new Mesh(scope.track(ferryModel()), walls)
  scene.add(ferry)
  const bottle = place(bottleModel()),
    marker = place(floatModel()),
    glints = place(glintsModel())
  const sample = new WaveSample()
  function afloat(mesh: Mesh, pos: Point, t: number) {
    sampleFast(world.sim.waveParams, pos.x, pos.z, wrapTime(t), sample)
    mesh.position.set(pos.x, sample.height, pos.z)
    mesh.rotation.z = Math.sin(t * 1.9 + pos.x) * 0.1
    mesh.rotation.x = Math.cos(t * 1.6 + pos.z) * 0.07
  }
  return () => {
    const t = world.sim.elapsed
    for (const { mesh, pos } of ports) afloat(mesh, pos, t)
    ferry.visible = !!voyage.restoredAt
    if (ferry.visible) {
      afloat(ferry, voyage.ferry, t)
      ferry.rotation.y = voyage.ferry.yaw
    }
    bottle.visible = voyage.hunt === 'bottle'
    marker.visible = voyage.hunt === 'charted'
    glints.visible = bottle.visible || marker.visible
    if (bottle.visible) {
      afloat(bottle, BOTTLE, t)
      bottle.rotation.z += 0.52
    }
    if (marker.visible) {
      afloat(marker, voyage.chest, t)
      marker.rotation.y = t * 0.36
    }
    if (glints.visible) {
      afloat(glints, bottle.visible ? BOTTLE : voyage.chest, t)
      glints.rotation.y = t * 0.66
      glints.scale.setScalar((bottle.visible ? 0.84 : 1.35) * (0.89 + 0.16 * Math.sin(t * 3.3)))
    }
  }
}
