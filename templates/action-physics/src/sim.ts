import RAPIER from '@dimforge/rapier3d-compat'
import { createRng } from '@lab/core'

export interface PhysicsInput {
  moveX: number
  moveZ: number
  jump: boolean
}

export interface PhysicsTuning {
  pushForce: number
  jumpImpulse: number
  gravity: number
  crateRestitution: number
}

export interface BodySnapshot {
  id: number
  x: number
  y: number
  z: number
  qx: number
  qy: number
  qz: number
  qw: number
}

export interface PhysicsSim {
  readonly seed: number
  readonly scenario: string
  tick: number
  elapsed: number
  knockedCount: number
  step(input: PhysicsInput, dt: number, tuning: PhysicsTuning): void
  getPlayerBody(): BodySnapshot
  getCrateBodies(): BodySnapshot[]
  serialize(): Record<string, unknown>
  dispose(): void
}

let rapierReady: Promise<void> | null = null

export function initRapier(): Promise<void> {
  if (!rapierReady) {
    rapierReady = RAPIER.init()
  }
  return rapierReady
}

function readBody(id: number, body: RAPIER.RigidBody): BodySnapshot {
  const t = body.translation()
  const r = body.rotation()
  return { id, x: t.x, y: t.y, z: t.z, qx: r.x, qy: r.y, qz: r.z, qw: r.w }
}

export async function createPhysicsSim(
  seed = 1,
  scenario = 'default',
  tuning: PhysicsTuning,
): Promise<PhysicsSim> {
  await initRapier()
  const rng = createRng(seed)
  const world = new RAPIER.World({ x: 0, y: tuning.gravity, z: 0 })
  world.timestep = 1 / 60

  // Static arena floor + walls
  const floorBody = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(0, -0.5, 0))
  world.createCollider(RAPIER.ColliderDesc.cuboid(10, 0.5, 10), floorBody)

  const playerBody = world.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(0, 1.2, 5.5)
      .setLinearDamping(0.6)
      .setAngularDamping(0.4)
      .setCcdEnabled(true),
  )
  world.createCollider(
    RAPIER.ColliderDesc.ball(0.65).setRestitution(0.3).setDensity(2.2),
    playerBody,
  )

  const crates: RAPIER.RigidBody[] = []
  const rows = scenario === 'tall-tower' ? 4 : 3
  for (let row = 0; row < rows; row++) {
    for (let col = -1; col <= 1; col++) {
      const jitter = rng.range(-0.04, 0.04)
      const crate = world.createRigidBody(
        RAPIER.RigidBodyDesc.dynamic().setTranslation(col * 1.15 + jitter, 0.55 + row * 1.05, -2.2),
      )
      world.createCollider(
        RAPIER.ColliderDesc.cuboid(0.5, 0.5, 0.5).setRestitution(tuning.crateRestitution),
        crate,
      )
      crates.push(crate)
    }
  }

  let tick = 0
  let elapsed = 0
  let knockedCount = 0

  return {
    seed,
    scenario,
    get tick() {
      return tick
    },
    set tick(v) {
      tick = v
    },
    get elapsed() {
      return elapsed
    },
    set elapsed(v) {
      elapsed = v
    },
    get knockedCount() {
      return knockedCount
    },
    set knockedCount(v) {
      knockedCount = v
    },
    step(input, dt, activeTuning) {
      tick += 1
      elapsed += dt
      world.gravity = { x: 0, y: activeTuning.gravity, z: 0 }
      world.timestep = dt

      if (input.moveX !== 0 || input.moveZ !== 0) {
        playerBody.applyImpulse(
          {
            x: input.moveX * activeTuning.pushForce * dt,
            y: 0,
            z: input.moveZ * activeTuning.pushForce * dt,
          },
          true,
        )
      }
      if (input.jump && playerBody.translation().y < 1.1) {
        playerBody.applyImpulse({ x: 0, y: activeTuning.jumpImpulse, z: 0 }, true)
      }

      world.step()

      knockedCount = crates.filter((c) => {
        const pos = c.translation()
        return Math.hypot(pos.x, pos.z + 2.2) > 2.0 || pos.y < 0.2
      }).length
    },
    getPlayerBody: () => readBody(0, playerBody),
    getCrateBodies: () => crates.map((c, idx) => readBody(idx + 1, c)),
    serialize() {
      const p = readBody(0, playerBody)
      return {
        seed,
        scenario,
        tick,
        elapsed: Number(elapsed.toFixed(4)),
        knockedCount,
        crateCount: crates.length,
        player: {
          x: Number(p.x.toFixed(3)),
          y: Number(p.y.toFixed(3)),
          z: Number(p.z.toFixed(3)),
        },
      }
    },
    dispose() {
      world.free()
    },
  }
}
