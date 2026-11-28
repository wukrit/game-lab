import { ResourceScope } from '@lab/core'
import {
  BoxGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DirectionalLight,
  FogExp2,
  GridHelper,
  Group,
  HemisphereLight,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardNodeMaterial,
  Object3D,
  PerspectiveCamera,
  PlaneGeometry,
  Quaternion,
  RingGeometry,
  Scene,
  SphereGeometry,
  Vector3,
} from 'three/webgpu'
import { createDebugGizmos, type DebugGizmos } from './debug-view.ts'
import type { ScenarioSpec, VehicleConfig, VehicleSnapshot, WheelSpec } from './sim/types.ts'

export type CameraPreset = 'chase' | 'hood' | 'side-profile' | 'wheel-closeup' | 'overview'

export const CAMERA_PRESETS: readonly CameraPreset[] = [
  'chase',
  'hood',
  'side-profile',
  'wheel-closeup',
  'overview',
]

export interface VehicleView {
  readonly scene: Scene
  readonly camera: PerspectiveCamera
  readonly gizmos: DebugGizmos
  sync(snapshot: VehicleSnapshot, alpha: number, frameDt: number, orbitActive: boolean): void
  setCameraPreset(preset: CameraPreset): void
  getCameraPreset(): CameraPreset
  snapCamera(snapshot: VehicleSnapshot): void
  resize(width: number, height: number): void
  dispose(): void
}

const MAX_SKIDS = 600
const MAX_SMOKE = 140

interface SmokeParticle {
  active: boolean
  age: number
  life: number
  pos: Vector3
  vel: Vector3
  scale: number
}

function dampAngle(a: number, b: number, lambda: number, dt: number): number {
  let diff = (b - a + Math.PI) % (Math.PI * 2)
  if (diff < 0) diff += Math.PI * 2
  diff -= Math.PI
  return a + diff * (1 - Math.exp(-lambda * dt))
}

function dampScalar(a: number, b: number, lambda: number, dt: number): number {
  return a + (b - a) * (1 - Math.exp(-lambda * dt))
}

const PRESET_BODY_COLOR: Record<string, string> = {
  'street-grip': '#e63946',
  'drift-coupe': '#a855f7',
  'baja-buggy': '#f59e0b',
}

export function createVehicleView(
  width: number,
  height: number,
  scenarioSpec: ScenarioSpec,
  wheelSpecs: readonly WheelSpec[],
  config: VehicleConfig,
): VehicleView {
  const scope = new ResourceScope()
  const scene = new Scene()
  const skyColor = '#162134'
  scene.background = new Color(skyColor)
  scene.fog = new FogExp2(skyColor, 0.0055)

  const camera = new PerspectiveCamera(48, Math.max(1, width) / Math.max(1, height), 0.15, 360)
  let activePreset: CameraPreset = 'chase'

  // Lighting: warm sun with car-following shadow frustum + cool sky/ground fill
  scene.add(new HemisphereLight('#c4dcff', '#2b3242', 0.95))
  const sun = new DirectionalLight('#ffefd6', 2.45)
  sun.castShadow = true
  sun.shadow.mapSize.set(1024, 1024)
  sun.shadow.camera.near = 2
  sun.shadow.camera.far = 90
  sun.shadow.camera.left = -28
  sun.shadow.camera.right = 28
  sun.shadow.camera.top = 28
  sun.shadow.camera.bottom = -28
  sun.shadow.bias = -0.0006
  scene.add(sun)
  scene.add(sun.target)

  // 1. Proving Ground floor, grid, painted skidpad & surface patches
  const ground = new Mesh(
    scope.track(new BoxGeometry(scenarioSpec.groundHalfX * 2, 1, scenarioSpec.groundHalfZ * 2)),
    scope.trackMaterial(
      new MeshStandardNodeMaterial({ color: '#242d3d', roughness: 0.92, metalness: 0.04 }),
    ),
  )
  ground.position.set(0, -0.5, 0)
  ground.receiveShadow = true
  scene.add(ground)

  const grid = new GridHelper(220, 44, '#3a4b68', '#2c384d')
  grid.position.y = 0.015
  scope.trackObject(grid)
  scene.add(grid)

  // Painted skidpad rings at (0, 0, 38)
  const paintMat = scope.trackMaterial(
    new MeshStandardNodeMaterial({ color: '#e2e8f0', roughness: 0.85 }),
  )
  for (const r of [18, 24]) {
    const ring = new Mesh(scope.track(new RingGeometry(r - 0.18, r + 0.18, 64)), paintMat)
    ring.rotation.x = -Math.PI / 2
    ring.position.set(0, 0.025, 38)
    scene.add(ring)
  }

  // Surface friction test patches
  for (const patch of scenarioSpec.surfaces) {
    const pw = patch.maxX - patch.minX
    const pd = patch.maxZ - patch.minZ
    const mesh = new Mesh(
      scope.track(new PlaneGeometry(pw, pd)),
      scope.trackMaterial(
        new MeshStandardNodeMaterial({
          color: patch.color,
          roughness: patch.surface === 'ice' ? 0.18 : patch.surface === 'wet' ? 0.25 : 0.95,
          metalness: patch.surface === 'ice' || patch.surface === 'wet' ? 0.25 : 0.02,
        }),
      ),
    )
    mesh.rotation.x = -Math.PI / 2
    mesh.position.set((patch.minX + patch.maxX) * 0.5, 0.022, (patch.minZ + patch.maxZ) * 0.5)
    mesh.receiveShadow = true
    scene.add(mesh)
  }

  // Proving ground static boxes (ramps, bumps, banked berm, perimeter)
  for (const box of scenarioSpec.boxes) {
    const mesh = new Mesh(
      scope.track(
        new BoxGeometry(box.halfExtents.x * 2, box.halfExtents.y * 2, box.halfExtents.z * 2),
      ),
      scope.trackMaterial(
        new MeshStandardNodeMaterial({ color: box.color, roughness: 0.78, metalness: 0.08 }),
      ),
    )
    mesh.position.set(box.pos.x, box.pos.y, box.pos.z)
    mesh.rotation.set(box.rot.x, box.rot.y, box.rot.z)
    mesh.castShadow = box.kind !== 'barrier'
    mesh.receiveShadow = true
    scene.add(mesh)
  }

  // Visual slalom cones
  const coneGeo = scope.track(new ConeGeometry(0.24, 0.72, 10))
  const coneMat = scope.trackMaterial(
    new MeshStandardNodeMaterial({
      color: '#ff6b1a',
      emissive: '#992c00',
      emissiveIntensity: 0.25,
      roughness: 0.5,
    }),
  )
  for (const c of scenarioSpec.cones) {
    const mesh = new Mesh(coneGeo, coneMat)
    mesh.position.set(c.x, 0.36, c.z)
    mesh.castShadow = true
    scene.add(mesh)
  }

  // 2. Stylized procedural car chassis + 4 articulated wheels
  const carRoot = new Group()
  scene.add(carRoot)

  const bodyColor = PRESET_BODY_COLOR[config.preset] ?? '#e63946'
  const bodyMat = scope.trackMaterial(
    new MeshStandardNodeMaterial({ color: bodyColor, roughness: 0.32, metalness: 0.42 }),
  )
  const trimMat = scope.trackMaterial(
    new MeshStandardNodeMaterial({ color: '#1b2230', roughness: 0.72, metalness: 0.15 }),
  )
  const glassMat = scope.trackMaterial(
    new MeshStandardNodeMaterial({ color: '#101a2b', roughness: 0.12, metalness: 0.85 }),
  )
  const headlightMat = scope.trackMaterial(
    new MeshStandardNodeMaterial({
      color: '#fff8db',
      emissive: '#ffe9a8',
      emissiveIntensity: 1.4,
      roughness: 0.2,
    }),
  )
  const brakeLightMat = new MeshStandardNodeMaterial({
    color: '#ff2b2b',
    emissive: '#ff1f1f',
    emissiveIntensity: 0.35,
    roughness: 0.3,
  })
  scope.trackMaterial(brakeLightMat)

  const revLightMat = new MeshStandardNodeMaterial({
    color: '#eef6ff',
    emissive: '#ffffff',
    emissiveIntensity: 0.05,
    roughness: 0.25,
  })
  scope.trackMaterial(revLightMat)

  const bodyW = config.trackWidth * 0.98
  const bodyL = config.wheelbase * 1.56
  const lowerBody = new Mesh(scope.track(new BoxGeometry(bodyW, 0.48, bodyL)), bodyMat)
  lowerBody.position.set(0, 0.24, 0)
  lowerBody.castShadow = true
  lowerBody.receiveShadow = true
  carRoot.add(lowerBody)

  const splitter = new Mesh(scope.track(new BoxGeometry(bodyW * 1.03, 0.12, bodyL * 1.02)), trimMat)
  splitter.position.set(0, 0.02, 0)
  carRoot.add(splitter)

  const cabin = new Mesh(scope.track(new BoxGeometry(bodyW * 0.82, 0.44, bodyL * 0.48)), glassMat)
  cabin.position.set(0, 0.66, 0.18)
  cabin.castShadow = true
  carRoot.add(cabin)

  const roof = new Mesh(scope.track(new BoxGeometry(bodyW * 0.78, 0.08, bodyL * 0.42)), bodyMat)
  roof.position.set(0, 0.89, 0.2)
  carRoot.add(roof)

  // Rear wing / spoiler
  const wing = new Mesh(scope.track(new BoxGeometry(bodyW * 0.94, 0.07, 0.28)), trimMat)
  wing.position.set(0, 0.66, bodyL * 0.45)
  carRoot.add(wing)

  // Front headlights (-Z) & rear brake/reverse lights (+Z)
  for (const sx of [-1, 1]) {
    const hl = new Mesh(scope.track(new BoxGeometry(0.32, 0.11, 0.08)), headlightMat)
    hl.position.set(sx * (bodyW * 0.34), 0.31, -bodyL * 0.5 - 0.02)
    carRoot.add(hl)

    const bl = new Mesh(scope.track(new BoxGeometry(0.38, 0.11, 0.08)), brakeLightMat)
    bl.position.set(sx * (bodyW * 0.32), 0.34, bodyL * 0.5 + 0.02)
    carRoot.add(bl)

    const rl = new Mesh(scope.track(new BoxGeometry(0.14, 0.08, 0.08)), revLightMat)
    rl.position.set(sx * (bodyW * 0.14), 0.22, bodyL * 0.5 + 0.02)
    carRoot.add(rl)
  }

  // 4 Articulated Wheel Hubs (steer pivot -> spin hub -> tire + rim + spoke)
  const tireMat = scope.trackMaterial(
    new MeshStandardNodeMaterial({ color: '#181c24', roughness: 0.88, metalness: 0.05 }),
  )
  const rimMat = scope.trackMaterial(
    new MeshStandardNodeMaterial({ color: '#cbd5e1', roughness: 0.3, metalness: 0.75 }),
  )
  const spokeMat = scope.trackMaterial(
    new MeshStandardNodeMaterial({ color: '#38bdf8', roughness: 0.3, metalness: 0.6 }),
  )

  const wheelWidth = config.preset === 'baja-buggy' ? 0.34 : 0.26
  const tireGeo = scope.track(
    new CylinderGeometry(config.wheelRadius, config.wheelRadius, wheelWidth, 20),
  )
  tireGeo.rotateZ(Math.PI / 2)
  const rimGeo = scope.track(
    new CylinderGeometry(config.wheelRadius * 0.6, config.wheelRadius * 0.6, wheelWidth + 0.02, 14),
  )
  rimGeo.rotateZ(Math.PI / 2)
  const spokeGeo = scope.track(new BoxGeometry(wheelWidth + 0.04, config.wheelRadius * 1.05, 0.07))

  const wheelNodes: Array<{ steerPivot: Group; spinHub: Group; visualLength: number }> = []
  for (const spec of wheelSpecs) {
    const steerPivot = new Group()
    steerPivot.position.set(
      spec.localHardpoint.x,
      spec.localHardpoint.y - config.restLength,
      spec.localHardpoint.z,
    )
    const spinHub = new Group()
    const tire = new Mesh(tireGeo, tireMat)
    tire.castShadow = true
    const rim = new Mesh(rimGeo, rimMat)
    const spoke = new Mesh(spokeGeo, spokeMat)
    spinHub.add(tire, rim, spoke)
    steerPivot.add(spinHub)
    carRoot.add(steerPivot)
    wheelNodes.push({ steerPivot, spinHub, visualLength: config.restLength })
  }

  // 3. Ring-buffered Instanced Skidmarks (1 draw call)
  const skidGeo = scope.track(new PlaneGeometry(wheelWidth * 0.9, 0.55))
  skidGeo.rotateX(-Math.PI / 2)
  const skidMat = scope.trackMaterial(
    new MeshStandardNodeMaterial({
      color: '#0b0e14',
      roughness: 0.95,
      transparent: true,
      opacity: 0.52,
      depthWrite: false,
    }),
  )
  const skidMesh = new InstancedMesh(skidGeo, skidMat, MAX_SKIDS)
  skidMesh.frustumCulled = false
  const zeroMat = new Matrix4().makeScale(0, 0, 0)
  for (let i = 0; i < MAX_SKIDS; i++) skidMesh.setMatrixAt(i, zeroMat)
  skidMesh.instanceMatrix.needsUpdate = true
  scene.add(skidMesh)
  let skidCursor = 0

  // 4. Pooled CPU Instanced Tire Smoke / Dust Particles (1 draw call)
  const smokeGeo = scope.track(new SphereGeometry(0.28, 7, 6))
  const smokeMat = scope.trackMaterial(
    new MeshStandardNodeMaterial({
      color: '#cbd5e1',
      roughness: 1,
      transparent: true,
      opacity: 0.35,
      depthWrite: false,
    }),
  )
  const smokeMesh = new InstancedMesh(smokeGeo, smokeMat, MAX_SMOKE)
  smokeMesh.frustumCulled = false
  for (let i = 0; i < MAX_SMOKE; i++) smokeMesh.setMatrixAt(i, zeroMat)
  smokeMesh.instanceMatrix.needsUpdate = true
  scene.add(smokeMesh)

  const smokePool: SmokeParticle[] = Array.from({ length: MAX_SMOKE }, () => ({
    active: false,
    age: 0,
    life: 0.7,
    pos: new Vector3(),
    vel: new Vector3(),
    scale: 1,
  }))
  let smokeCursor = 0

  const gizmos = createDebugGizmos(scene, scope)

  // Scratch objects (zero per-frame allocations)
  const prevPos = new Vector3()
  const currPos = new Vector3()
  const interpPos = new Vector3()
  const prevQuat = new Quaternion()
  const currQuat = new Quaternion()
  const interpQuat = new Quaternion()
  const fwdVec = new Vector3()
  const rightVec = new Vector3()
  const upVec = new Vector3()
  const travelVec = new Vector3()
  const behindVec = new Vector3()
  const dummy = new Object3D()

  const rig = {
    yaw: 0,
    pitch: 0.24,
    dist: 6.4,
    height: 1.75,
    fov: 48,
  }

  function computeTargetChaseYaw(
    posForward: Vector3,
    vel: { x: number; z: number },
  ): { yaw: number; drift: number } {
    const speed = Math.hypot(vel.x, vel.z)
    if (speed > 1.2) {
      travelVec.set(vel.x / speed, 0, vel.z / speed)
    } else {
      travelVec.set(posForward.x, 0, posForward.z).normalize()
    }
    const flatFwdX = posForward.x
    const flatFwdZ = posForward.z
    const flatLen = Math.hypot(flatFwdX, flatFwdZ) || 1
    const fx = flatFwdX / flatLen
    const fz = flatFwdZ / flatLen

    const dot = Math.max(-1, Math.min(1, fx * travelVec.x + fz * travelVec.z))
    const slip = Math.acos(dot)
    const drift =
      Math.max(0, Math.min(1, (slip - 0.14) / 0.55)) * Math.max(0, Math.min(1, (speed - 3) / 10))
    const blend = 0.52 + 0.36 * drift

    behindVec.set(
      -(fx * (1 - blend) + travelVec.x * blend),
      0,
      -(fz * (1 - blend) + travelVec.z * blend),
    )
    if (behindVec.lengthSq() < 1e-5) behindVec.set(-fx, 0, -fz)
    behindVec.normalize()
    return { yaw: Math.atan2(behindVec.x, behindVec.z), drift }
  }

  function positionCamera(snapshot: VehicleSnapshot, frameDt: number, snap: boolean): void {
    fwdVec.set(0, 0, -1).applyQuaternion(interpQuat)
    rightVec.set(1, 0, 0).applyQuaternion(interpQuat)
    upVec.set(0, 1, 0).applyQuaternion(interpQuat)

    const portraitScale = camera.aspect < 1 ? 1.32 : 1.0

    if (activePreset === 'hood') {
      camera.fov = 56
      camera.updateProjectionMatrix()
      camera.position.copy(interpPos).addScaledVector(upVec, 1.02).addScaledVector(fwdVec, 0.35)
      camera.lookAt(
        interpPos.x + fwdVec.x * 18,
        interpPos.y + 0.75 + fwdVec.y * 18,
        interpPos.z + fwdVec.z * 18,
      )
      return
    }

    if (activePreset === 'side-profile') {
      camera.fov = 38
      camera.updateProjectionMatrix()
      const sideDist = 6.2 * portraitScale
      camera.position.copy(interpPos).addScaledVector(rightVec, sideDist)
      camera.position.y = interpPos.y + 0.85
      camera.lookAt(interpPos.x, interpPos.y + 0.35, interpPos.z)
      return
    }

    if (activePreset === 'wheel-closeup') {
      camera.fov = 36
      camera.updateProjectionMatrix()
      camera.position
        .copy(interpPos)
        .addScaledVector(rightVec, 2.55 * portraitScale)
        .addScaledVector(fwdVec, 1.45)
      camera.position.y = interpPos.y + 0.35
      camera.lookAt(
        interpPos.x + rightVec.x * 0.7 + fwdVec.x * 1.1,
        interpPos.y - 0.1,
        interpPos.z + rightVec.z * 0.7 + fwdVec.z * 1.1,
      )
      return
    }

    if (activePreset === 'overview') {
      camera.fov = 45
      camera.updateProjectionMatrix()
      camera.position.set(interpPos.x + 18, interpPos.y + 26, interpPos.z + 24)
      camera.lookAt(interpPos.x, interpPos.y, interpPos.z - 6)
      return
    }

    // Default: velocity-aligned scalar chase rig
    const { yaw: targetYaw } = computeTargetChaseYaw(fwdVec, snapshot.chassis.vel)
    const speedRatio = Math.min(1, snapshot.telemetry.speedMs / 42)
    const targetDist = (6.3 + speedRatio * 1.2) * portraitScale
    const targetHeight = (1.75 + speedRatio * 0.35) * (camera.aspect < 1 ? 1.2 : 1.0)
    const targetFov = 48 + speedRatio * 12

    if (snap) {
      rig.yaw = targetYaw
      rig.dist = targetDist
      rig.height = targetHeight
      rig.fov = targetFov
    } else {
      rig.yaw = dampAngle(rig.yaw, targetYaw, 5.2, frameDt)
      rig.dist = dampScalar(rig.dist, targetDist, 4.5, frameDt)
      rig.height = dampScalar(rig.height, targetHeight, 4.5, frameDt)
      rig.fov = dampScalar(rig.fov, targetFov, 4.0, frameDt)
    }

    if (Math.abs(camera.fov - rig.fov) > 0.05) {
      camera.fov = rig.fov
      camera.updateProjectionMatrix()
    }

    camera.position.set(
      interpPos.x + Math.sin(rig.yaw) * rig.dist,
      Math.max(0.65, interpPos.y + rig.height),
      interpPos.z + Math.cos(rig.yaw) * rig.dist,
    )
    camera.lookAt(interpPos.x + fwdVec.x * 3.0, interpPos.y + 0.65, interpPos.z + fwdVec.z * 3.0)
  }

  return {
    scene,
    camera,
    gizmos,
    sync(snapshot, alpha, frameDt, orbitActive) {
      prevPos.set(
        snapshot.prevChassis.pos.x,
        snapshot.prevChassis.pos.y,
        snapshot.prevChassis.pos.z,
      )
      currPos.set(snapshot.chassis.pos.x, snapshot.chassis.pos.y, snapshot.chassis.pos.z)
      interpPos.lerpVectors(prevPos, currPos, alpha)

      prevQuat.set(
        snapshot.prevChassis.quat.x,
        snapshot.prevChassis.quat.y,
        snapshot.prevChassis.quat.z,
        snapshot.prevChassis.quat.w,
      )
      currQuat.set(
        snapshot.chassis.quat.x,
        snapshot.chassis.quat.y,
        snapshot.chassis.quat.z,
        snapshot.chassis.quat.w,
      )
      interpQuat.slerpQuaternions(prevQuat, currQuat, alpha)

      carRoot.position.copy(interpPos)
      carRoot.quaternion.copy(interpQuat)

      // Follow shadow frustum around car so shadows stay razor-sharp across the 220m map
      sun.position.set(interpPos.x + 18, interpPos.y + 28, interpPos.z + 16)
      sun.target.position.copy(interpPos)

      // Brake & reverse lights
      brakeLightMat.emissiveIntensity = snapshot.telemetry.brakeLights ? 2.4 : 0.35
      revLightMat.emissiveIntensity = snapshot.telemetry.reversingLights ? 2.0 : 0.05

      // Articulated wheel meshes + skidmarks & smoke
      const smoothAlpha = 1 - Math.exp(-Math.max(frameDt, 1 / 120) / 0.03)
      let skidsDirty = false
      let smokeDirty = false

      for (let i = 0; i < snapshot.wheels.length; i++) {
        const w = snapshot.wheels[i]
        const spec = wheelSpecs[i]
        const node = wheelNodes[i]
        if (!w || !spec || !node) continue

        node.visualLength += (w.suspensionLength - node.visualLength) * smoothAlpha
        node.steerPivot.position.set(
          spec.localHardpoint.x,
          spec.localHardpoint.y - node.visualLength,
          spec.localHardpoint.z,
        )
        node.steerPivot.rotation.y = w.steerAngle
        node.spinHub.rotation.x = -w.spinAngle

        if (w.grounded && w.combinedSlip > 1.15 && snapshot.telemetry.speedMs > 3.0) {
          // Stamp skidmark quad at contact point
          const velYaw = Math.atan2(snapshot.chassis.vel.x, snapshot.chassis.vel.z)
          dummy.position.set(
            w.worldContactPoint.x,
            w.worldContactPoint.y + 0.025,
            w.worldContactPoint.z,
          )
          dummy.rotation.set(0, velYaw, 0)
          dummy.scale.set(1, 1, 1)
          dummy.updateMatrix()
          skidMesh.setMatrixAt(skidCursor, dummy.matrix)
          skidCursor = (skidCursor + 1) % MAX_SKIDS
          skidsDirty = true

          // Spawn tire smoke puff
          if (snapshot.tick % 2 === 0) {
            const p = smokePool[smokeCursor]
            if (p) {
              p.active = true
              p.age = 0
              p.life = 0.55
              p.pos.set(w.worldContactPoint.x, w.worldContactPoint.y + 0.14, w.worldContactPoint.z)
              p.vel.set(
                Math.sin(snapshot.tick * 1.7 + i) * 0.6,
                1.2,
                Math.cos(snapshot.tick * 2.3 + i) * 0.6,
              )
              p.scale = 0.7
              smokeCursor = (smokeCursor + 1) % MAX_SMOKE
            }
          }
        }
      }

      if (skidsDirty) skidMesh.instanceMatrix.needsUpdate = true

      for (let i = 0; i < smokePool.length; i++) {
        const p = smokePool[i]
        if (!p?.active) continue
        p.age += frameDt
        if (p.age >= p.life) {
          p.active = false
          smokeMesh.setMatrixAt(i, zeroMat)
        } else {
          p.pos.addScaledVector(p.vel, frameDt)
          const t = p.age / p.life
          const s = p.scale * (1 + t * 2.2) * (1 - t * 0.85)
          dummy.position.copy(p.pos)
          dummy.rotation.set(0, 0, 0)
          dummy.scale.setScalar(Math.max(0.01, s))
          dummy.updateMatrix()
          smokeMesh.setMatrixAt(i, dummy.matrix)
        }
        smokeDirty = true
      }
      if (smokeDirty) smokeMesh.instanceMatrix.needsUpdate = true

      gizmos.update(snapshot)

      if (!orbitActive) {
        positionCamera(snapshot, Math.max(frameDt, 1 / 120), false)
      }
    },
    setCameraPreset(preset) {
      activePreset = preset
    },
    getCameraPreset: () => activePreset,
    snapCamera(snapshot) {
      interpPos.set(snapshot.chassis.pos.x, snapshot.chassis.pos.y, snapshot.chassis.pos.z)
      interpQuat.set(
        snapshot.chassis.quat.x,
        snapshot.chassis.quat.y,
        snapshot.chassis.quat.z,
        snapshot.chassis.quat.w,
      )
      positionCamera(snapshot, 1 / 60, true)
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
