import type { ResourceScope } from '@lab/core'
import { attribute, positionLocal, vec3 } from 'three/tsl'
import { DoubleSide, Mesh, MeshLambertNodeMaterial, type Scene } from 'three/webgpu'
import { copyScenery } from '../assets/model-assets.ts'
import type { Atmosphere } from '../shaders/atmosphere.ts'
import { createSurfaceFog } from '../shaders/fog.ts'
import { WaveSample } from '../sim/types.ts'
import { BOTTLE, type Point, type Voyage } from '../sim/voyage.ts'
import { sampleFast, wrapTime } from '../sim/waves.ts'
import type { HelmWorld } from '../sim/world.ts'

// The painted flag extends toward -Z from the same mast in both settlement models.
const FLAG_MAST_Z = -20.7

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
  const buoy = scope.track(copyScenery('lantern'))
  function place(geometry: typeof buoy) {
    const mesh = new Mesh(geometry, material)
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
    const town = new Mesh(scope.track(copyScenery(key ? 'wharf' : 'market')), walls)
    town.name = port.name
    town.position.set(port.x, 0, port.z)
    town.rotation.y = key ? Math.PI : 0
    town.receiveShadow = town.castShadow = true
    scene.add(town)
    return { mesh: place(buoy), pos: { x: port.x, z: port.z + (key ? -10 : 10) } }
  })
  const ferry = new Mesh(scope.track(copyScenery('ferry')), walls)
  scene.add(ferry)
  const bottle = place(scope.track(copyScenery('bottle'))),
    marker = place(scope.track(copyScenery('float'))),
    glints = place(scope.track(copyScenery('glints')))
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
