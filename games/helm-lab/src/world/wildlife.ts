import type { ResourceScope } from '@lab/core'
import {
  float,
  instanceIndex,
  positionGeometry,
  positionLocal,
  sin,
  smoothstep,
  vec3,
} from 'three/tsl'
import {
  type BufferGeometry,
  DoubleSide,
  DynamicDrawUsage,
  InstancedMesh,
  MeshLambertNodeMaterial,
  Object3D,
  OctahedronGeometry,
  type Quaternion,
  type Scene,
  type Vector3,
} from 'three/webgpu'
import { copyScenery } from '../assets/model-assets.ts'
import type { Atmosphere } from '../shaders/atmosphere.ts'
import { createSurfaceFog } from '../shaders/fog.ts'
import { contourPoint, wallSegments } from '../sim/island-shape.ts'
import { clamp, smoothstep as ease } from '../sim/math.ts'
import { depthAt } from '../sim/seabed.ts'
import { WaveSample } from '../sim/types.ts'
import { dir, omega, sampleFast, waveNumber, wrapTime } from '../sim/waves.ts'
import { unitHash } from '../sim/weather.ts'
import type { HelmWorld } from '../sim/world.ts'

const TAU = 2 * Math.PI
export function createWildlife(
  scene: Scene,
  scope: ResourceScope,
  world: HelmWorld,
  air: Atmosphere,
) {
  const { scenario, seed } = world
  const transform = new Object3D()
  function batch(geo: BufferGeometry, count: number, foam = false) {
    scope.track(geo)
    const mat = scope.track(
      new MeshLambertNodeMaterial({
        vertexColors: !foam,
        side: DoubleSide,
        color: foam ? 0xdafaff : 0xffffff,
      }),
    )
    mat.setupFog = createSurfaceFog(air.fog)
    const mesh = scope.track(new InstancedMesh(geo, mat, count))
    mesh.instanceMatrix.setUsage(DynamicDrawUsage)
    mesh.frustumCulled = false
    scene.add(mesh)
    return mesh
  }
  type Batch = ReturnType<typeof batch>
  const gulls = batch(copyScenery('gull'), Math.max(1, scenario.islands.length * 5))
  const traders = batch(copyScenery('trader'), 4)
  const pod = batch(copyScenery('dolphin'), 3)
  // Keep the pale stripe legible when the animal crests in the hull shadow.
  pod.material.emissiveNode = vec3(0.011, 0.04, 0.061).mul(air.night.mul(-0.7).add(1))
  const spray = batch(new OctahedronGeometry(1), 320, true)
  spray.material.emissiveNode = vec3(0.28, 0.56, 0.7).mul(air.night.mul(-0.8).add(1))
  function place(mesh: Batch) {
    if (mesh.count >= mesh.instanceMatrix.count) return
    transform.updateMatrix()
    mesh.setMatrixAt(mesh.count++, transform.matrix)
  }
  // The node material applies the instance matrix before positionNode.
  // Measure wing and tail flex on the source model, then offset the posed vertex.
  const id = float(instanceIndex)
  const glide = sin(air.clock.mul(1.2).add(id.mul(3.56)))
    .mul(0.5)
    .add(0.5)
  const beat = sin(air.clock.mul(14).add(id.mul(1.71)))
    .mul(glide)
    .mul(0.48)
  gulls.material.positionNode = positionLocal.add(
    vec3(0, positionGeometry.x.abs().pow(1.45).mul(beat), 0),
  )
  const fluke = sin(air.clock.mul(8).add(id.mul(2))).mul(0.31)
  pod.material.positionNode = positionLocal.add(
    vec3(0, fluke.mul(smoothstep(0.22, 1.5, positionGeometry.z)), 0),
  )
  const sample = new WaveSample()
  const swell = dir(0),
    period = TAU / omega(0)
  const rocks = scenario.islands.flatMap((island, index) => {
    if (island.kind === 'cay') return []
    const sites = island.kind === 'isle' ? 5 : 8
    return Array.from({ length: sites }, (_, i) => {
      const point = contourPoint(
        island,
        Math.floor((wallSegments(island) * (i + 0.38)) / sites),
        1.01,
      )
      const d = Math.hypot(point.x, point.y)
      const x = island.pos.x + point.x,
        z = island.pos.z + point.y
      // The first wave is tallest. Start the plume just before its crest.
      const phase = (waveNumber(0) * (swell.x * x + swell.y * z) - Math.PI * 0.5) / TAU
      return {
        x,
        z,
        dx: point.x / d,
        dz: point.y / d,
        phase: phase - Math.floor(phase),
        key: index * 19 + i,
      }
    })
  })
  const batches = [gulls, traders, pod, spray]
  function update(ship: Vector3, orientation: Quaternion, speed: number) {
    const t = air.clock.value
    for (const mesh of batches) mesh.count = 0
    const daylight = 1 - air.night.value
    for (const island of scenario.islands) {
      const d = Math.hypot(ship.x - island.pos.x, ship.z - island.pos.z)
      const visible = (1 - ease(215, 325, d)) * daylight * (1 - 0.7 * air.rain.value)
      if (visible < 0.02) continue
      for (let i = 0; i < 5; i++) {
        const phase = unitHash(island.shapeSeed, i) * TAU
        const r = island.radius + 6 + phase * 2
        const a = (t * (4 + i * 0.82)) / r + phase
        const x = island.pos.x + Math.sin(a) * r,
          z = island.pos.z + Math.cos(a) * r
        transform.position.set(
          x,
          5 + phase * 0.93 + island.height * 0.27 + Math.sin(a * 3 + i) * 2,
          z,
        )
        transform.rotation.set(
          0.09 * Math.sin(t + i),
          a - Math.PI * 0.5,
          0.29 * Math.sin(t * 0.86 + phase),
          'YXZ',
        )
        transform.scale.setScalar((0.9 + i * 0.13) * visible)
        place(gulls)
      }
    }

    // Far traffic orbits outside the playable foreground. Parallax from
    // the camera is small enough to avoid steering into a decorative hull.
    for (let i = 0; i < 4; i++) {
      const a = 0.21 + i * 1.69 + t * (i % 2 === 0 ? 0.003 : -0.004)
      const d = 515 + unitHash(seed, i + 64) * 130
      transform.position.set(
        ship.x + Math.sin(a) * d,
        -0.5 + Math.sin(t + i) * 0.36,
        ship.z - Math.cos(a) * d,
      )
      transform.rotation.set(
        0,
        -a + (i % 2 === 0 ? -0.5 : 0.5) * Math.PI,
        0.07 * Math.sin(t * 1.2 + i),
        'YXZ',
      )
      transform.scale.setScalar(0.69 + i * 0.08)
      place(traders)
    }
    const wrapped = wrapTime(t)
    function surface(x: number, z: number) {
      sampleFast(world.sim.waveParams, x, z, wrapped, sample)
      return sample.height
    }
    function splash(
      x: number,
      z: number,
      dx: number,
      dz: number,
      age: number,
      scale: number,
      key: number,
    ) {
      const y = surface(x, z)
      for (let i = 0; i < 16; i++) {
        const side = unitHash(key, i + 91) - 0.5
        const lift = unitHash(key, i + 211)
        const v = age * (1.12 + 0.32 * lift) - 0.21 * unitHash(key, i + 59)
        if (v <= 0 || v >= 1) continue
        const out = v * scale * (1 + side),
          spread = side * scale * (1.4 + v * 3)
        transform.position.set(
          x + dx * out + dz * spread,
          y + v * (1 - v) * scale * (3.2 + 6 * lift),
          z + dz * out - dx * spread,
        )
        transform.rotation.set(0.22, 0, side * 0.8)
        const size = (0.052 + 0.125 * unitHash(key, i)) * scale * (1 - v)
        transform.scale.set(size, size * (1 + Math.abs(v - 0.5) * 2.3), size)
        place(spray)
      }
    }
    for (const rock of rocks) {
      const distance = Math.hypot(ship.x - rock.x, ship.z - rock.z)
      if (distance > 165) continue
      const age = ((t + (1 - rock.phase) * period + 0.24) % period) / 1.32
      if (age < 1)
        splash(
          rock.x,
          rock.z,
          rock.dx,
          rock.dz,
          age,
          (1 - ease(120, 165, distance)) *
            (1.22 + air.rain.value * 0.86) *
            Math.min(1, world.getTelemetry().seaState),
          rock.key,
        )
    }
    const visit = Math.floor(t / 68)
    const seconds = (t % 68) - 7 - unitHash(seed, visit + 95) * 28
    if (seconds > 0 && seconds < 18 && speed > 1.3) {
      const side = unitHash(seed, visit + 23) > 0.5 ? 1 : -1
      const yaw = Math.atan2(
        2 * (orientation.w * orientation.y + orientation.x * orientation.z),
        1 - 2 * (orientation.y ** 2 + orientation.x ** 2),
      )
      const right = Math.cos(yaw),
        forward = Math.sin(yaw)
      for (let i = 0; i < 3; i++) {
        const x =
          side * (world.config.hull_beam * 0.5 + 2.8 + i * 1.65 + Math.sin(seconds * 0.82 + i))
        const z = 6 - i * 1.9 - seconds * 0.98 + Math.cos(i + seconds * 1.6) * 0.91
        const wx = ship.x + right * x + forward * z,
          wz = ship.z - forward * x + right * z
        if (depthAt(wx, wz, scenario) < 4) continue
        const cycle = (seconds * 0.346 + i * 0.29) % 1
        const jump = clamp((cycle - 0.12) / 0.6, 0, 1)
        const strength = ease(0, 1.3, seconds) * (1 - ease(16, 18, seconds)) * ease(1.3, 2.8, speed)
        const y = surface(wx, wz) - 1.48 + strength * jump * (1 - jump) * 9.6
        transform.position.set(wx, y, wz)
        transform.rotation.set(
          (0.5 - jump) * 1.83,
          yaw + 0.12 * Math.cos(seconds + i),
          0.08 * Math.sin(seconds * 2 + i),
          'YXZ',
        )
        transform.scale.setScalar(1.12 - i * 0.11)
        place(pod)
        if (cycle > 0.6)
          splash(
            wx + forward * (cycle - 0.6) * 3,
            wz + right * (cycle - 0.6) * 3,
            right * side,
            -forward * side,
            (cycle - 0.6) / 0.4,
            strength * 0.49,
            i + 58,
          )
      }
    }
    for (const mesh of batches) {
      mesh.visible = mesh.count > 0
      if (mesh.visible) mesh.instanceMatrix.needsUpdate = true
    }
  }
  return { update }
}
